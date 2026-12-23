---
layout: post
title: SQLi-Labs第31关括号双引号WAF参数污染审计Writeup
date: "2026-12-12 14:20:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, waf, hpp, parentheses, double-quote, php, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第31关括号双引号WAF参数污染审计（目录：`Less-31/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-31`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools，源码diff对比工具

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第31关
- 请求方式与参数：GET，核心参数为URL查询参数id（括号加双引号上下文与HPP模拟）
- 核心关注点：login.php第39行id=($id)括号双引号拼接SELECT语句，及第79行跳转缺exit
- 考点：Less-31括号加双引号上下文，login.php标题误写Less-30，index.php缺失error_reporting(0)，HPP与缺少exit

## 三、解题思路

Less-31是WAF与HPP参数污染系列的最后一关，包含index.php、login.php和hacked.php三个文件。它在Less-30双引号包裹的基础上，于SQL语句外层又增加了一对圆括号，形成id=($id)的复合上下文。仔细审计本地源码还能发现两处真实差异：index.php省略了error_reporting(0)，而login.php第5行HTML标题依然复制粘贴保留着Less-30字样。

在login.php第22至28行，程序依旧执行java_implimentation()截取原始QUERY_STRING中首个id开头的片段（未校验等号边界、限长30字符）交由whitelist()校验，随后却从PHP $_GET["id"]读取末值解码结果并手动拼接双引号，最终代入第39行WHERE id=($id)（限制首行返回）的SQL语句。由于whitelist()第79行header("Location: hacked.php")后依然没有exit，加上index.php完全无WAF且未屏蔽PHP报错，整体防线与前两关一样脆弱。

审计Less-31应重点做三组对比：一是对比Less-30确认SQL新增外层圆括号且两文件均开启了mysql_error()；二是确认index.php未调用error_reporting(0)，在PHP提示开启环境下可能额外泄露变量未初始化或运行警告；三是核查login.php第5行错误标题、第79行缺失exit以及第119行未转义QUERY_STRING输出，确保完整覆盖SQL、HPP、信息泄露与XSS四类面。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-31/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-31/login.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Connection: close
```

向login.php传入id=1返回HTTP200并输出对应账户记录，浏览器标签标题误显示Less-30 Protection with WAF，底部Hint展示原始QUERY_STRING。若在index.php不传id参数且PHP开启了notice级别提示，第67行输出未初始化$hint可能产生额外PHP警告（因该文件缺少error_reporting(0)）。在login.php传入单个非法参数时，关闭自动重定向即可看到302响应体中仍输出了第53行mysql_error()报错。

2、输入源与前置逻辑定位。index.php第13至50行不含任何WAF函数，也省略了Less-29/30中的error_reporting(0)，第28至31行给$id拼上双引号并放入圆括号SQL，第45行开启print_r(mysql_error())。login.php第17行保留了error_reporting(0)，第22至28行沿用java_implimentation()和whitelist()，第39行执行id=($id)查询，第53行开启mysql_error()，第119行直接echo未转义QUERY_STRING。

3、核心汇聚点白盒审计。汇聚点login.php第39行与index.php第31行均为WHERE id=($id)（限制首行返回），其中$id是未经转义的双引号字符串。由于前置模拟校验与后端$_GET读取存在首值/末值解析差异，加上外层圆括号并不具备任何参数化隔离能力，以及whitelist()缺少exit、index.php无保护旁路、login.php第119行反射XSS和明文result.txt日志，整套三文件架构存在多重连锁风险。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
# Less-29/Less-30/Less-31三关横向源码对照表
[SQL包裹形态（均限制首行返回）]
  Less-29: id=单引号包裹$id
  Less-30: id=双引号包裹$id
  Less-31: id=(双引号包裹$id)

[报错与元数据差异]
  Less-31的index.php: 省略error_reporting(0)，mysql_error()第45行开启
  Less-31的login.php: 保留error_reporting(0)，mysql_error()第53行开启
  标题复制错误: Less-31的login.php第5行title误写Less-30

[三关共同核心缺陷]
  1. index.php均无WAF校验，构成直接旁路入口
  2. java_implimentation()首值与PHP $_GET末值解码存在解析差异
  3. substr固定截取30字符且未校验第3位是否为等号
  4. whitelist()跳转hacked.php后缺少exit，SQL继续执行
  5. 原始QUERY_STRING未转义回显（XSS面）
  6. 明文result.txt日志写入Web公开目录

[统一加固路线]
  全局php.ini关闭display_errors，所有入口统一使用PDO预处理绑定

[验证检查单]
  元数据修正: 将login.php第5行title从Less-30更新为Less-31
  HPP验证: 提交重复同名参数时直接返回HTTP400拒绝
  重定向验证: 关闭自动跟随时确认302响应体无SQL结果
```

5、工程级修复与安全加固。修复Less-31需要将三关共有的结构性缺陷一并根除：第一，在index.php和login.php统一废除字符串拼接，改用PDO或mysqli预处理绑定id参数，彻底消除括号与双引号上下文的注入面；第二，拒绝重复同名参数并统一参数解析来源，确保白名单严格匹配最终参与查询的参数变量；第三，在whitelist()拒绝时直接返回HTTP400并立刻exit，禁止依赖无exit的302重定向；第四，统一生产环境错误配置（不依赖零散error_reporting(0)掩盖问题，而是通过php.ini关闭display_errors并记录服务端日志），屏蔽mysql_error()输出；第五，修正login.php第5行错误标题，对Hint执行htmlspecialchars编码并移除result.txt日志写入。

6、修复后回归验证。回归测试按五步执行：一是两个入口传入合法id=1均返回准确业务记录且login.php标题显示Less-31；二是传入重复同名参数或以id开头非id=的干扰参数时直接返回400；三是传入单值非法参数时返回400或空体302，无任何SQL执行结果或MySQL报错；四是在不传id参数条件下访问index.php确认无未初始化变量警告泄露；五是确认Hint已完成HTML转义且result.txt无法访问。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为加上圆括号和双引号就能增强WAF防护效果。

- 现象：看到Less-31比Less-29多出括号和双引号就误以为攻击面已收敛。
- 原因：括号和双引号只是SQL字面量与分组语法，只要底层仍在拼接字符串且WAF存在HPP与缺exit缺陷，风险等级不变。
- 解决：从根本上废除字符串SQL拼接，统一落实参数化绑定与严格白名单。

2、忽视login.php标题复制错误引发的资产识别混淆。

- 现象：在浏览器和报告截图中看到Less-30标题，误将Less-31数据记入上一关。
- 原因：Less-31 login.php第5行直接复制了Less-30模板未修改title标签。
- 解决：核对URL路径与磁盘目录，并在修复时同步更正页面标题元数据。

3、依赖零散error_reporting(0)而不是全局安全报错配置。

- 现象：Less-31 index.php漏写error_reporting(0)后，在调试环境出现未定义变量提示暴露路径或结构。
- 原因：靠单文件手写抑制报错很容易遗漏，且也会把真正需要排查的逻辑bug一并吞掉。
- 解决：在php.ini中统一设置display_errors为Off、log_errors为On，并显式初始化页面变量。

4、只修WAF规则而放任旁路入口与XSS回显。

- 现象：即使给login.php修好了HPP校验，攻击面仍可通过无防护的index.php与未转义Hint进入。
- 原因：多文件演示结构中防护逻辑未下沉到共享层，且缺少输出编码规范。
- 解决：统一收敛所有入口至共享认证校验与PDO数据访问层，并对所有动态输出执行实体编码。

## 六、问题与解答

**问：横向对比Less-29至31三关，前置WAF模型暴露了哪些共性架构问题？**

答：三关共同暴露出四类典型架构反模式：一是旁路绕过，同目录index.php未接入任何校验；二是解析差异，前置模拟层取原始QUERY_STRING首值并截断30位，而后端PHP $_GET取末值解码结果；三是阻断失效，whitelist()发出302跳转头后漏写exit导致SQL照常执行；四是依赖外挂防线却忽视应用内参数化查询与输出编码。

**问：Less-31的index.php省略error_reporting有何审计意义？**

答：虽然error_reporting(0)本身也不是最佳实践（它隐藏了运行异常不利于维护），但在一个本意需要屏蔽报错的组件中，index.php漏掉该行而login.php保留该行，说明错误处理完全靠人工逐文件复制维护。在display_errors开启的服务器上，缺失id参数就可能触发未初始化$hint提示并泄露服务器路径或代码行号。

**问：工程上如何彻底避免网关WAF与后端PHP之间出现HPP解析差异？**

答：最稳妥的方案是双层约定：在网关和WAF层统一配置重复参数检测策略，一旦发现查询串或POST表单体中存在同名参数直接拒绝并返回HTTP400（除业务明确声明并加[]的数组参数外）；同时在后端应用内不再单独解析原始QUERY_STRING做二次校验，而是直接对业务逻辑即将消费的那份规范化参数执行白名单验证和预处理绑定。

**问：为什么在防御HPP的同时还要强调拒绝非标准等号前缀切片？**

答：Less-29至31的java_implimentation()只检查前2个字符是否等于id而没有检查第3个字符是否为=，这意味着像identity=1或id_token=abc这类毫无关系的普通参数也会被误认成id参数并参与白名单判断，既可能造成误拦截影响可用性，也可能被构造来污染前置校验结果。因此必须使用标准键值对解析器精确匹配完整参数名。

## 七、总结

- Less-31将SQL改为id=($id)括号双引号结构，login.php标题误写Less-30且index.php漏写error_reporting(0)。
- Less-29至31完整演示了旁路入口、HPP解析差异、substr切片漏洞与302跳转缺exit四重风险。
- 前置WAF不能替代应用内参数化查询，必须统一参数解析来源并拒绝重复同名参数。
- 错误处理应通过全局php.ini配置集中管控，切勿依赖零散的error_reporting(0)与mysql_error()注释。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP注入漏洞防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Injection_Prevention_Cheat_Sheet.html)
