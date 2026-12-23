---
layout: post
title: SQLi-Labs第29关WAF参数污染与解析差异审计Writeup
date: "2026-12-11 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, waf, hpp, parser-differential, whitelist, php, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第29关WAF参数污染与解析差异审计（目录：`Less-29/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-29`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools，本地PHP多文件源码审计工具

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第29关
- 请求方式与参数：GET，核心参数为URL查询参数id（模拟前置Java与后端PHP解析差异）
- 核心关注点：login.php第38行单引号拼接$_GET["id"]的SELECT语句，及第78行跳转后缺少exit
- 考点：Less-29多文件结构（index/login/hacked），HPP解析差异（首值与末值），whitelist()跳转缺exit，未受保护旁路入口index.php

## 三、解题思路

Less-29标题为Protection with WAF，引入了三个协同文件：无防护的index.php、带模拟WAF校验的login.php以及拦截提示页hacked.php。本关模拟了企业架构中常见的前置Java网关WAF与后端PHP应用串联场景，核心考点在于HTTP参数污染（HPP）导致的解析差异：当同一URL查询串中出现重复参数名时，不同技术栈选取哪个值作为有效参数并不一致。

本地login.php第86至105行用java_implimentation()函数（注意源码拼写为implimentation）模拟前置层逻辑：按&拆分$_SERVER["QUERY_STRING"]，遇到第一个以id开头的片段就截取第3位起最多30个字符并返回，再交由第68至81行的whitelist()用/^\d+$/进行纯数字校验。然而第25行真正代入SQL查询的$id来自PHP内置$_GET["id"]，PHP对同名参数默认遵循后值覆盖前值原则且会执行URL解码。更严重的是，whitelist()校验失败调用header("Location: hacked.php")后未执行exit或die，导致脚本继续向下执行第38行SQL查询并把结果写入302响应体。

审计带WAF或网关保护的应用时，应同时检查四条路径：一是是否存在未经过WAF的旁路直连入口（如本关index.php根本未调用whitelist()）；二是前置校验层与后端业务层读取的是否为同一份解析、解码并规范化后的参数对象；三是参数截取逻辑（如substr偏移与长度限制）是否准确匹配参数名和=边界；四是拦截跳转或拒绝响应后是否立即终止脚本执行。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-29/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-29/login.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Connection: close
```

向Less-29/index.php传入id=1时直接进入无WAF查询并回显结果；向Less-29/login.php传入id=1时，java_implimentation()提取出1并通过whitelist()校验，页面返回HTTP200与账户信息，底部Hint显示原始$_SERVER["QUERY_STRING"]。若在login.php提交单个非数字id参数，响应头会包含Location: hacked.php的302跳转，但在Burp Repeater中关闭自动跟随重定向即可观察到关键异常：响应体依然继续执行并输出了第38行SQL查询结果或mysql_error()报错。

2、输入源与前置逻辑定位。本关包含三个PHP文件。index.php第20至50行完全没有调用任何WAF函数，仅读取$_GET["id"]并输出原始查询串Hint与mysql_error()。login.php第22至27行先取原始QUERY_STRING供java_implimentation()校验，同时又单独读取$_GET["id"]留给SQL使用；第94至97行判断substr前2位是否等于id而未检查第3个字符是否为=，且从第3位起固定截取30字符会截断超长参数。hacked.php仅为静态警告页，提供返回login.php的链接。

3、核心汇聚点白盒审计。login.php存在三处叠加缺陷：第一，检验对象$id1与使用对象$id分离，一旦出现重复同名参数或前置特殊参数名（如以id开头但非id=的片段），两者取值不再一致；第二，whitelist()第78行调用header("Location: hacked.php")后缺少exit终止，致使即使拦截触发，第38行单引号拼接SQL依然会被执行；第三，第52行print_r(mysql_error())依然开启，且第118行直接echo原始QUERY_STRING未做HTML转义。此外index.php作为完全无校验的旁路入口，直接绕过了login.php中的全部控制。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
# Less-29三文件架构与HPP解析差异审计表
[入口文件对比]
  index.php: 无whitelist()校验，无java_implimentation()，直接查库并输出mysql_error()
  login.php: 先取QUERY_STRING首值校验，再把$_GET["id"]拼入SQL
  hacked.php: 静态拦截提示页，仅包含返回login.php的链接

[解析差异分析] login.php
  校验取值($id1): 按&拆分QUERY_STRING -> 取首个前2字符为id的片段
  截取逻辑: substr从第3位截取最多30字符，未检验第3位是否为等号
  白名单规则: 正则/^\d+$/校验$id1
  业务取值($id): PHP $_GET["id"]自动URL解码，同名参数取最后一个值
  执行穿透: header("Location: hacked.php")后缺少exit终止

[响应状态与观测结论]
  正常单值id=1: 返回HTTP200，账户字段正常回显，Hint显示QUERY_STRING
  单值非法参数: 返回302重定向，但响应体仍包含SQL执行结果或报错
  多值同名参数形态: 检验层与业务层读取的不是同一参数值（解析差异）
  旁路入口风险: 直接访问index.php即可绕过login.php全部控制

[工程修复清单]
  1. 统一参数来源并拒绝重复同名参数
  2. 所有拦截跳转后立即exit或直接返回HTTP400
  3. 全入口迁至PDO预处理，关闭mysql_error()并转义Hint

[验证检查单]
  旁路排查: 确保index.php与login.php共享相同参数化查询
  重定向验证: 关闭自动跟随时确认302响应体无SQL结果
```

5、工程级修复与安全加固。工程修复需要同时解决解析一致性、旁路入口与终止执行三方面问题。第一，在网关和后端统一HPP策略，明确拒绝包含重复同名参数的请求（返回HTTP400），并确保安全校验直接作用在后端业务代码最终使用的同一份规范化参数上，严禁一边解析原始QUERY_STRING一边读取$_GET。第二，在whitelist()拒绝分支调用header后立刻执行exit（更推荐直接返回HTTP400/403并exit，避免重定向掩盖拦截状态），同时修正参数名精确匹配，禁止固定30字符截断。第三，为index.php补齐同样严格的校验或下线冗余入口，全面采用PDO预处理绑定id参数，关闭mysql_error()回显，并对第118行Hint输出执行htmlspecialchars编码。

6、修复后回归验证。回归测试应核验五项指标：一是合法单值id=1访问login.php与index.php均正常返回业务结果；二是提交重复同名参数（如两个id参数）时，网关或后端直接返回HTTP400拒绝，绝不进入SQL查询；三是提交单值非数字参数时，响应状态码为400或302且响应体为空/统一安全提示，确认第38行SQL未被执行；四是提交以id开头但非id=的干扰参数时不会被误解析；五是确认Hint已转义且无MySQL报错泄露。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、在浏览器自动跳转下漏看302响应体仍执行了SQL。

- 现象：在浏览器访问非法id立即跳到hacked.php，便误以为login.php的拦截完全成功。
- 原因：whitelist()第78行调用header("Location: hacked.php")后没有exit，PHP继续跑完了第38行查询并把内容塞进302响应体。
- 解决：拦截测试必须在Burp Repeater中不跟随重定向检查原始响应体，并在所有拒绝跳转后加exit。

2、忽视校验层与业务层读取的是两套解析结果。

- 现象：看到whitelist()使用了严格的纯数字正则/^\d+$/，误判该接口绝对防注入。
- 原因：校验的是原始QUERY_STRING首个匹配项，查询却用的是PHP $_GET末次解码值，二者在多值或编码形态下会脱节。
- 解决：拒绝重复同名参数，并确保校验与业务使用同一个已规范化参数变量且叠加PDO预处理。

3、忽视java_implimentation()中substr截断与前缀误判。

- 现象：以为explode后判断substr前2位等于id就精准定位了id参数。
- 原因：第94至97行没有验证第3位是等号，任何以id开头的参数名都会误匹配，且超过30位的输入会被截断。
- 解决：使用标准URL解析器按完整键名精确匹配，拒绝手动substr切片解析查询串。

4、只加固login.php而放任同目录index.php裸奔。

- 现象：所有安全测试用例都只针对login.php，遗漏了无WAF保护的index.php。
- 原因：index.php直接暴露在同一Web目录下且访问同一张users表，完全绕过login.php的白名单。
- 解决：将安全控制下沉至共享数据访问层并全面清点对外路由，避免单页加装外挂式WAF。

## 六、问题与解答

**问：为什么说Less-29即使采用了严格的纯数字白名单/^\d+$/依然失守？**

答：问题不在于正则/^\d+$/本身，而在于它校验的对象与SQL查询使用的对象不是同一个值。login.php用java_implimentation()从原始QUERY_STRING取首个匹配片段交给whitelist()，而第38行SQL却使用PHP自动解码且后值覆盖前值的$_GET["id"]。此外whitelist()触发跳转后未执行exit，使白名单彻底失去了阻断效果。

**问：HTTP参数污染在不同Web框架间为什么会导致解析差异？**

答：HTTP标准RFC并未强制规定查询串中出现多个同名参数时的唯一取值规则。因此不同栈演化出了不同行为：例如Tomcat/Servlet常见取第一个值，ASP.NET可能用逗号拼接多个值，而PHP $_GET默认由最后一个值覆盖前面的值。当前置WAF与后端应用采用不同解析规则时，安全边界就会在差异处被击穿。

**问：为什么在Burp中关闭自动跟随重定向对审计login.php非常关键？**

答：浏览器遇到302响应头和Location字段时会立刻丢弃当前响应体并跳转到hacked.php，导致开发者只看到拦截警告页，根本看不到隐藏在302响应体里的真实执行结果。关闭自动重定向查看原始报文后，才能发现因缺少exit而穿透执行的SQL查询和mysql_error()输出。

**问：面对类似Less-29的WAF架构隐患应该优先在哪个层级修复？**

答：WAF应定位为纵深防御的辅助层，绝不能作为修复SQL注入的唯一手段。最根本的修复是在后端应用自身统一实施三项控制：一是在数据访问层使用PDO或mysqli预处理绑定；二是统一规范化参数并拒绝重复同名参数，确保校验对象与业务消费对象完全一致；三是清点并收敛类似index.php的无保护旁路入口。

## 七、总结

- Less-29通过index.php、login.php和hacked.php演示了旁路入口、HPP解析差异与缺少exit三类经典架构缺陷。
- 安全校验与业务使用必须绑定同一份规范化变量，并明确拒绝重复同名参数与前缀混淆参数。
- header("Location: hacked.php")后缺少exit会让拦截沦为摆设，审计务必检查原始302响应体。
- WAF不能替代应用内参数化查询，所有对外入口必须统一落实PDO预处理与输出编码。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP注入漏洞防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Injection_Prevention_Cheat_Sheet.html)
