---
layout: post
title: PikachuToken防暴力破解Writeup
date: "2026-12-08 11:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, brute-force, token, web]
---

## 一、学习环境

- 靶机：PikachuToken防暴力破解（路由：`vul/burteforce/bf_token.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools与本地源码审阅工具

## 二、题目信息

- 平台：Pikachu
- 题型：Web，Token防暴力破解
- 请求方式与参数：POST，核心参数为username、password、token与submit
- 核心关注点：将面向CSRF防护的同步会话Token误用为防爆破机制且生成熵弱并使用松散比较
- 考点：CSRF令牌与防爆破边界混淆、Token熵值强度、松散比较隐患与服务端限流设计

## 三、解题思路

本关在登录表单中引入了隐藏域`token`，页面每次加载时都会在后端生成一个新值写入`$_SESSION["token"]`，并回填到表单`<input type="hidden" name="token">`节点中随POST请求一并提交。关卡标题特意带有一个疑问号，提示学习者思考防跨站请求伪造的同步令牌机制能否真正阻止自动化暴力破解。理解CSRF防护与认证频率治理之间的本质区别，是设计正确Web安全架构的关键一课。

同步令牌模式（Synchronizer Token Pattern）的设计目标是向服务端证明当前请求来自本站点受同源策略保护的页面上下文，从而阻止第三方站点借用受害者浏览器Cookie发起跨站伪造请求。它并不验证操作者是否为真实人类，也无法限制合法会话自身主动高频发起请求。在本关实现中，客户端只需维持同一`PHPSESSID`并读取每次HTTP响应HTML里自动回发的新隐藏域值，即可持续获得合法令牌通过校验。此外，`inc/function.php`的`set_token`函数采用`mt_rand`与基于微秒时间的`uniqid`拼接，熵值可预测而非密码学安全随机源，且`bf_token.php`第36行使用松散相等运算符`==`而非`hash_equals`进行比对。

先在浏览器与代理工具中抓取连续两次访问与提交的完整请求响应对，观察`token`值在每次响应后如何刷新以及与`PHPSESSID`的绑定关系。随后查阅`bf_token.php`与`inc/function.php`中`set_token`函数的执行顺序，确认验证逻辑与重新生成逻辑的先后关系。再通过固定Token重放与同步更新Token两类无害对照验证令牌的实际作用范围，最终提出CSRF防护与防爆破控制分离且令牌密码学加固的工程修复方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/burteforce/bf_token.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /vul/burteforce/bf_token.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml,application/xml;q=0.9
Accept-Language: zh-CN,zh;q=0.9
Accept-Encoding: gzip, deflate
Content-Type: application/x-www-form-urlencoded
Content-Length: 79
Origin: http://192.168.216.129
Connection: close
Cookie: PHPSESSID=sample_session_id
Referer: http://192.168.216.129/vul/burteforce/bf_token.php

username=sample_user&password=sample_pass&token=sample_token_value&submit=Login
```

首次访问页面后，DevTools元素面板可见表单内存在隐藏输入项`name="token"`，其值为一串无点号的数字字母混合串。提交匹配当前会话的令牌与无效测试口令后，服务端返回HTTP状态码200，响应体提示账号或密码不存在，同时HTML源码中的隐藏域`value`已被替换为一枚全新的令牌值；若提交过期或不匹配的令牌，则返回`csrf token error`。

2、输入源与前置逻辑定位。源码第24行要求`submit`、`username`、`password`与`token`四项POST字段全部存在且为真值，随后在第26至28行读取对应参数并准备`users`表预处理查询语句。第36行将提交的`$token`与`$_SESSION["token"]`做松散比较，通过后才执行数据库口令比对。关键顺序位于第63行：无论本次请求是GET加载还是POST验证成功或失败，程序都会在渲染表单前无条件调用`set_token`刷新会话令牌并回写HTML。另需留意第13行沿用了`bf_client.php`的赋值笔误，第97行`form`标签结尾存在多余双引号。

3、核心汇聚点白盒审计。审阅`inc/function.php`第69至74行可知，`set_token`通过`mt_rand`生成10000至99999的五位随机前缀并传给`uniqid`去除小数点生成令牌，这两者均不属于CSPRNG密码学安全随机源，在已知请求时间窗时熵空间有限。主文件第36行使用`==`松散比较且未事先校验`isset($_SESSION["token"])`与字符串类型，存在PHP弱类型边界隐患。更重要的是，该机制将新令牌无障碍地回发给同一客户端，缺少速率限制、账号锁定、渐进退避以及人机验证，因此即使令牌本身无法跨站伪造，也完全无法阻止同会话内的自动化连续提交。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照环境：本地隔离Pikachu靶场源码审计与Repeater状态迁移诊断
基线载体：POST提交username、password、隐藏域token与submit=Login
对照项1：重复提交上一次已消费过的旧token值
对照项1观测：HTTP状态码200，页面输出csrf token error，但响应隐藏域中立刻下发新token
对照项2：使用同一PHPSESSID读取响应体中的最新token值并替换进下一次诊断POST请求
对照项2观测：顺利通过令牌检查并进入账号比对流程，返回username or password is not exists提示
对照项3：缺少token字段或留空提交
对照项3观测：因第24行入口条件未满足，直接跳过校验与查询且仅刷新表单新token
对照项4：检查set_token调用时机与bf_token.php第63行位置
对照项4观测：每次响应都会稳定覆盖旧会话令牌并在HTML表单中公开回传新值
对照项5：跨会话提交另一PHPSESSID下获取的token
对照项5观测：命中第53行csrf token error分支，确认令牌仅与当前会话绑定
响应观测指标：隐藏域token刷新规律、csrf token error提示与账号比对分支差异
源码关键位置：bf_token.php第24至63行及inc/function.php第69至74行set_token函数
安全判定结论：同步令牌能阻断跨站请求伪造但不能防御直接自动化爆破，且令牌生成与比对实现均需加固
```

5、工程级修复与安全加固。工程修复首先应将防CSRF与防暴力破解解耦：令牌生成改用`bin2hex(random_bytes(32))`保证密码学安全熵值，校验前显式确认会话键存在且为字符串，改用`hash_equals`执行常量时间严格比对，并配合Cookie的`SameSite`属性强化同源保护。针对暴力破解风险，须在认证入口接入基于账号与来源IP双维度的限流器、指数退避延迟、风险触发式服务端验证码以及多因素认证，同时将口令存储升级为Argon2id或bcrypt并在登录成功后立即调用`session_regenerate_id`轮换会话。

6、修复后回归验证。修复后在测试环境确认跨站来源请求以及携带错误、空值或旧令牌的提交均被稳定拒绝并触发安全审计记录；检查新生成的令牌长度为64位十六进制高熵字符串且未依赖时间戳或`mt_rand`。随后以受控方式连续触发超过阈值的带有效令牌失败登录请求，验证即使令牌每次同步更新，系统仍能按预期触发HTTP状态码429或临时锁定策略。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、将CSRF令牌错误等同于防暴力破解控件。

- 现象：看到登录表单每次提交后都会更换隐藏随机串，便误判接口已经彻底阻止了自动化猜解。
- 原因：混淆了跨站请求伪造防护（限制请求来源）与暴力破解防护（限制认证尝试速率与成本）这两种完全不同的威胁模型。
- 解决：在安全设计评审时按威胁类型逐一映射控制措施，CSRF由高熵同步令牌与`SameSite`负责，爆破由限流、退避、锁定与MFA负责。

2、只关注单次令牌失效而在排查中误判机制不可绕过。

- 现象：在Repeater中直接连点Send重放同一报文，第二次立即出现`csrf token error`，于是误以为令牌成功防住了自动提交。
- 原因：普通单报文重放不会提取响应HTML里下发的新令牌，而`bf_token.php`恰恰在每次响应后都会通过`set_token`重新发一枚有效值给客户端。
- 解决：理解状态化HTTP交互的完整闭环，检查每次响应是否同步刷新并回传了下一轮凭证，而非仅凭静态重放报错下结论。

3、使用`uniqid`与`mt_rand`拼接伪随机安全令牌。

- 现象：虽然生成的令牌看起来包含十几位不规则字符，但在安全审计中仍被标记为可预测令牌缺陷。
- 原因：`uniqid`底层依赖当前系统微秒时间，`mt_rand`属于非密码学伪随机数生成器，无法满足会话安全与防伪令牌的不可预测性要求。
- 解决：在PHP7及以上环境中统一改用基于操作系统熵源的`random_bytes`配合`bin2hex`或`base64_encode`生成至少256位熵值的令牌。

4、源码复制粘贴导致的菜单状态与HTML语法瑕疵。

- 现象：浏览`bf_token.php`时发现`form`标签属性多了一个双引号且条件里写着`bf_client.php`，容易干扰静态扫描或解析脚本。
- 原因：开发阶段复用其他关卡模板文件后未清理无关字符串与错误符号，属于典型代码卫生问题。
- 解决：在修复与审计过程中保持模板干净规范，借助HTML校验器、静态分析工具及代码审查消除潜在的解析歧义与笔误。

## 六、问题与解答

**问：CSRF同步令牌在同源攻击面之外为什么无法阻断暴力破解？**

答：同源策略保护的是其他恶意网页不能读取目标站点响应体里的隐藏令牌，从而阻止静默跨站伪造。但暴力破解客户端本身就是直接通信的请求方，不受浏览器同源策略制约，能够自由保存自己的会话Cookie并从每次HTML响应中提取下一枚有效令牌。只要缺少频率限制和人类成本验证，合法令牌就能被连续合法地获取并消费。

**问：在多标签页并发打开同一登录页时一次性令牌设计会带来什么问题？**

答：如果服务端每次GET加载都无条件用新值覆盖唯一的`$_SESSION["token"]`，用户同时打开两个登录标签页时，先打开的标签页提交表单会因会话令牌已被后打开页面覆盖而误报`csrf token error`。工程上通常会为CSRF令牌设置与会话绑定的生命周期而非每次页面加载盲目覆盖，或采用有限容量的令牌集合与双提交策略兼顾多标签体验。

**问：为什么登录接口即使已经有高熵CSRF令牌也依然建议配置`SameSite`属性？**

答：单一控制措施容易因开发疏漏或解析差异出现单点失效，例如个别接口漏加令牌核验或存在子域同站污染。为会话Cookie显式配置`SameSite=Lax`或`Strict`配合`HttpOnly`和`Secure`，能够在浏览器网络层提供额外的默认防护基线，形成多层纵深防御体系。

**问：在PHP中比较安全令牌时为何必须选用`hash_equals`而非双等号？**

答：双等号松散比较不仅存在弱类型隐式转换风险，而且普通字符串比较在遇到首个不匹配字节时会提前返回，理论上存在微弱的耗时侧信道差异。`hash_equals`要求双方均为字符串并执行恒定时间的逐字节异或比对，同时杜绝了类型混淆与时序推断问题。

**问：针对登录页面本身实施防CSRF保护还有什么现实意义？**

答：虽然未登录表单看似不涉及已有敏感权限操作，但缺少CSRF保护的登录接口可能被用于登录CSRF攻击，即诱导受害者浏览器静默登录到攻击者控制的账号，从而收集受害者后续在该站点产生的操作数据或检索记录。因此给登录接口配置规范的高熵令牌仍然是有价值的防御实践。

## 七、总结

- 同步Token解决的是跨站请求伪造问题，不能替代针对认证接口的限流、锁定与人机核验。
- 安全令牌必须来自`random_bytes`等密码学安全随机源，并使用`hash_equals`执行严格比对。
- 每次响应无条件刷新并公开回传新令牌，使直接通信客户端可以持续合法地通过令牌检查。
- 登录接口应同时具备CSRF防护、会话轮换、强口令哈希与双维度频率限制四类独立控制。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASP会话管理指南](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
