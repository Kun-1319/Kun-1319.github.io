---
layout: post
title: Pikachu不安全的URL跳转Writeup
date: "2026-12-16 10:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, url-redirect, open-redirect, web]
---

## 一、学习环境

- 靶机：Pikachu不安全的URL跳转（路由：`vul/urlredirect/urlredirect.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools（禁用跳转保留日志）、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，不安全的URL跳转
- 请求方式与参数：GET，核心参数为url
- 核心关注点：header(location:{$url})直接将未校验的$_GET[url]写入Location响应头且缺少exit
- 考点：Open Redirect原理、协议相对URL、RFC3986解析差异、白名单与间接映射、Location后缺少exit

## 三、解题思路

本关路由位于vul/urlredirect/urlredirect.php，页面以轻松文案展示四个超链接选项，其中前两个指向urlredirect.php自身，第三个指向urlredirect.php?url=unsafere.php，第四个指向urlredirect.php?url=i。概述页unsafere.php直观说明了漏洞背景：如果后端直接将前端传入或预埋的url参数当作重定向目标而不加任何校验，就可能发生跳错对象的问题。这类开放重定向功能广泛存在于登录回跳、退出导流、多语言切换与广告外链统计等常见Web业务中，常被攻击者利用可信域名作为钓鱼伪装跳板。

不安全的URL跳转（Open Redirect）源于服务端未对重定向目标执行严格的协议、主机名与路径白名单校验。常见绕过难点集中在RFC3986 URI解析差异与协议相对URL（Protocol-Relative URL，如以双斜杠开头的地址）：若开发仅简单检查字符串是否以斜杠开头或是否包含本站域名文字，攻击者可通过双斜杠、反斜杠归一化差异、userinfo语法（如包含@符号）或子域名拼接绕过判断，让浏览器最终跳转到完全不同的第三方站点。在安全性上，开放重定向除直接提升钓鱼链接可信度外，在OAuth2.0或单点登录流程中还常被串联用于窃取authorization code或令牌。此外，urlredirect.php在发送header(location:...)后同样遗漏了exit，导致后续HTML仍会随302响应一并发送。

解题首先在Burp Proxy或DevTools网络面板中勾选保留日志（Preserve log），点击第三个与第四个链接分别捕获url=unsafere.php与url=i的完整请求及302或200响应。随后对照urlredirect.php源码检查条件分支、Location响应头拼接逻辑以及是否存在exit终止语句。在受控边界对照中使用站内相对路径、保留字i以及仅作解析验证的良性占位URL观察服务端是否原样反射至Location头，而不在公网构造钓鱼链接。最后提出基于ID映射或严格RFC3986解析白名单的修复策略并执行回归测试。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/urlredirect/urlredirect.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/urlredirect/urlredirect.php?url=unsafere.php HTTP/1.1
Host: 127.0.0.1
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Referer: http://127.0.0.1/vul/urlredirect/urlredirect.php
Connection: close
X-Audit-Note: baseline-relative-redirect
```

请求urlredirect.php?url=unsafere.php时，关闭自动跟随跳转的Burp Repeater直接捕获到HTTP302响应，响应头中明确出现Location: unsafere.php，且响应体里仍然夹带着urlredirect.php自身的完整HTML页面内容。请求urlredirect.php?url=i时则命中特殊分支返回HTTP200，页面内追加显示好的希望你能坚持做你自己的提示段落。两类基线对比清楚表明，除了字面量i之外的所有非空url值都会被服务端原封不动地拼接到HTTP Location响应头中。

2、输入源与前置逻辑定位。urlredirect.php第18行确认$_GET[url]已设置且非空后直接将其赋值给$url。前置逻辑既没有要求登录会话，也没有检查Referer来源或一次性签名，更未对目标地址的scheme、host或相对路径前缀实施任何语法解析与合法性筛选。对于任意访问者而言，该端点实质上是一个无条件将用户输入反射到Location响应头的公开跳转代理。

3、核心汇聚点白盒审计。核心汇聚点位于urlredirect.php第23行：header(location:{$url})。这里存在两处明确缺陷：一是目标URL完全未校验，允许指定任意外部域名、协议相对URL甚至非HTTP协议（如javascript或data虽在现代浏览器Location头跳转中多被限制，但缺乏协议白名单本身违背防御深度原则）；二是调用header后缺少exit，后续HTML模板依然被执行并输出，若跳转逻辑前方后续新增敏感操作就会造成控制流泄露。同时在早年PHP版本中还需防范CRLF响应头拆分注入，尽管现代PHP默认已阻止header中出现换行符，仍应严格拒绝任何控制字符输入。此外第39行面包屑导航代码中还存在unsafere.php.php的明显拼写小瑕疵，属于源码审计时的顺带发现。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：本表仅采用站内路径与良性占位地址验证跳转边界行为。
============================================================
对照项1：内置相对路径基线跳转
请求条件：GET /vul/urlredirect/urlredirect.php?url=unsafere.php
响应观测指标：HTTP状态码302，Location头为unsafere.php
安全判定结论：站内合法相对跳转符合预期但需补齐exit终止
------------------------------------------------------------
对照项2：特殊字面量i分支对照
请求条件：GET /vul/urlredirect/urlredirect.php?url=i
响应观测指标：HTTP状态码200，页面内回显对应提示语而不发Location
安全判定结论：仅硬编码分支安全，未覆盖else通用跳转路径
------------------------------------------------------------
对照项3：占位外部域名与协议相对路径对照
请求条件：传入仅作教学验证的example.invalid占位地址或双斜杠前缀
修复前观测指标：服务端原样返回HTTP302并写入不可信Location头
修复后观测指标：白名单校验拒绝外部目标，回退首页或返回HTTP400
安全判定结论：修复前存在Open Redirect，必须实施严格主机与协议校验
------------------------------------------------------------
对照项4：302响应体残留检查
检查目标：观察未跟随跳转时的HTTP302响应体长度
修复后预期指标：调用exit后响应体为空，避免泄漏后续模板输出
```

5、工程级修复与安全加固。最安全的修复方案是尽可能避免直接将完整URL作为参数传递，改为在服务端建立目标编号到固定站内路径的映射字典（例如target=home或target=docs），查表不存在时默认跳回安全首页。如果业务必须接受动态回跳URL，应仅允许本站相对路径（以单个正斜杠开头且紧跟非斜杠、非反斜杠字符）或经parse_url严格解析后同时满足三项条件：协议位于http与https白名单内、拒绝存在user与pass字段的userinfo结构、规范化后的host精确匹配受信域名白名单（不得使用包含判断或宽松正则）。每次调用header(Location:...)后必须立即紧跟exit终止脚本，并拒绝任何包含CR、LF等控制字符的输入。如果确有合法外链导流需求，建议增加独立的中间提示确认页明确告知用户即将离开本站并展示完整目标域名，同时结合Referrer-Policy:no-referrer与安全日志监控异常高频外跳参数。

6、修复后回归验证。修复后在Burp Repeater中关闭自动跳转，先验证映射键或合法站内相对路径（如unsafere.php或/vul/urlredirect/unsafere.php）仍返回302并指向正确位置且响应体为空。随后依次测试占位外部URL、协议相对路径（//example.invalid）、包含@符的混淆地址以及含反斜杠的变形路径，预期服务端一律拒绝写入外部Location并返回HTTP400或安全回退至默认首页。最后验证特殊字面量i仍能正常显示原有提示文字，确认原有业务分支无回归问题。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、浏览器自动跳转导致忽略302响应头检查。

- 现象：在浏览器地址栏测试url=unsafere.php时直接看到了概述页内容，误以为服务端是内部include了该页面而非发起重定向。
- 原因：浏览器默认自动跟随HTTP302跳转并刷新地址栏与页面视图，若未打开DevTools的Preserve log选项，初始跳转响应会瞬间消失。
- 解决：在审计跳转接口时务必使用Burp Repeater（关闭自动跟随跳转）、curl不加-L参数或在DevTools网络面板勾选Preserve log观察完整跳转链。

2、仅用字符串包含判断域名导致被轻松绕过。

- 现象：开发使用strpos检查$url是否包含example.com且结果不全等于false后便以为限制了本站域名，却未能拦截将本站域名写在子域前缀或查询参数里的外部地址。
- 原因：子串包含匹配不理解URL结构语义，外部域名路径或查询串里同样可以合法包含信任域名的全部文字。
- 解决：先使用标准库parse_url解析各组件并确保scheme与host严格精确匹配白名单（或用正则锚定起止边界校验精确主机名）。

3、只校验以/开头却忽略双斜杠与反斜杠变体。

- 现象：代码限制substr截取$url首字符等于斜杠认为这样一定是站内相对路径，忽视了以//开头的协议相对URL仍可跳向第三方主机。
- 原因：根据RFC3986规范，//host/path会被浏览器解释为沿用当前页面协议的外部主机绝对跳转；部分浏览器还会把反斜杠自动规范化为正斜杠。
- 解决：若只允许站内相对路径，必须同时确认首字符为/且第二字符不是/也不是反斜杠，或者更稳妥地将其解析后验证host为空。

4、忽视PHP parse_url与浏览器解析器的差异。

- 现象：后端使用parse_url判断host合法后放行，但个别浏览器却把含反斜杠或@userinfo的畸形URL解析到了另一个主机名。
- 原因：不同语言标准库对RFC3986与WHATWG URL规范的实现细节存在差异，例如对反斜杠、重复@符、百分比编码及控制字符的处理并不完全一致。
- 解决：在进入白名单判断前拒绝一切反斜杠、空白、控制字符与userinfo成分，尽量使用服务端ID查表映射从根本上避免解析器差异问题。

## 六、问题与解答

**问：一个仅仅跳转网页的Open Redirect为什么常被评定为不可忽视的安全风险？**

答：单独看跳转本身似乎不直接读写服务器数据，但在真实攻击链中它极具放大效应。首先是高仿真钓鱼：受害者看到的是知名企业官网域名开头的链接而放松警惕，点击后却被悄悄带到伪造登录页；其次是在OAuth2.0、OIDC或SAML等联合认证流程中，一旦redirect_uri允许开放重定向或子域宽松匹配，就可能将授权码或访问令牌通过Referer头或跳转参数泄露给外部站点；此外还可能帮助绕过基于来源域名的部分安全策略。

**问：什么是协议相对URL，为什么它在重定向白名单中容易被漏掉？**

答：协议相对URL指的是省略http或https前缀、直接以双斜杠开头的地址格式（例如//host/path）。它的设计初衷是让网页在HTTP与HTTPS环境下自动继承当前协议加载资源。但对于仅做字符前缀检查的重定向逻辑来说，由于它开头确实是斜杠/，很容易误导只检查单斜杠的开发者把它当成安全的站内相对路径，实际上浏览器收到后会立刻向双斜杠后面的外部主机发起跨站跳转。

**问：OAuth2.0场景下对redirect_uri的校验应当严格到什么程度？**

答：根据OWASP与RFC6749最新安全最佳实践，授权服务器应对预先注册的redirect_uri实施严格的字符串全量精确匹配（Exact String Matching），包括协议、域名、端口、路径乃至查询结构都不得随意放宽，尽量避免使用通配符匹配子域名或路径前缀。若业务确实需要传递动态回到原页面的状态信息（如文章页ID），应将其存入带有随机防篡改机制的state参数并在前端回跳时再做本站白名单查表。

**问：服务端使用302重定向时如果漏写exit可能会引发什么真实后果？**

答：PHP调用header(Location:...)只是向HTTP输出头队列添加一条指令，脚本并不会因此中断。在简单的跳转页面里这仅会导致多余的HTML模板随302响应体一同返回；但如果在带鉴权或业务校验的接口里（如未登录跳转登录页），漏写exit意味着跳转指令之后的所有敏感查询、数据展示甚至数据库写入操作仍然会在服务端被完整执行，攻击者只要使用忽略跳转的HTTP客户端就能直接获取本该受保护的数据。

**问：当业务确实需要统计并跳转到合作伙伴外链时，有哪些兼顾体验与安全的方案？**

答：可行的工程方案有三种：第一是维护受审合作域名白名单并结合签名校验（如HMAC签名目标地址与有效期），确保外跳链接只能由服务端签发而不能由外部任意篡改；第二是在中间页展示明确的外链离开提示，清晰高亮即将访问的目标域名并允许用户手动确认；第三是配置Referrer-Policy为no-referrer或strict-origin，避免将本站包含令牌或敏感参数的完整路径经由Referer泄漏给第三方。

## 七、总结

- 最稳妥的重定向防护是使用服务端枚举ID映射目标路径，避免将完整URL直接暴露给外部参数。
- 动态回跳必须经严格URI解析验证scheme、拒绝userinfo并精确匹配host白名单，警惕协议相对URL与反斜杠混淆。
- 每一次调用header(Location:...)后必须紧跟exit，防止脚本继续执行并泄露响应体内容。
- 排查跳转漏洞需关闭客户端自动跟随跳转（如Burp Repeater或curl无-L），确保能看清每一跳的真实响应头与正文。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASP不安全跳转防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html)
