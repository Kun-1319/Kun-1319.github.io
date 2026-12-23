---
layout: post
title: SQLi-Labs第22关CookieBase64双引号报错注入Writeup
date: "2026-12-08 14:00:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, cookie-injection, base64, double-quotes, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第22关CookieBase64双引号报错注入（目录：`Less-22/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-22`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater（含Decoder模块）、浏览器DevTools应用面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第22关
- 请求方式与参数：HTTP POST登录与Base64编码Cookie请求头，核心参数为登录表单uname/passwd（受check_input保护）及经base64_encode编码的Cookie字段uname
- 核心关注点：base64_decode解码后手动拼接双引号包裹的SELECT查询，失败时die输出mysql_error
- 考点：Base64编码Cookie与双引号定界组合、单双引号边界差异对照、复用静态资源细节排查、会话安全与参数化修复

## 三、解题思路

第22关是Cookie注入三部曲（第20至22关）的最后一关，HTML标题标明为双引号字符串型Cookie报错注入。它将第21关的Base64编码包装与第14关的双引号手动定界结合到了一起：既对表层黑盒测试隐去了原始字符特征，又让仅针对单引号做边界验证的审计过程更容易出现漏判。这类多重表象叠加在老旧遗留系统与自研框架中相当常见，需要依赖扎实的白盒数据流追踪逐层剥离。

Less-22/index.php整体结构高度复用第21关：登录分支使用check_input保护POST表单，成功时在第89行调用setcookie下发经base64_encode编码后的username并设置一小时过期时间，再通过header跳转回当前页。在已携带Cookie的else分支中，第144行调用base64_decode($cookee)还原明文，第145行手动给解码结果两侧拼接双引号得到变量cookee1，第147行将其直接嵌入users表SELECT查询的WHERE username条件并附加LIMIT单行限制（无外层圆括号）。若MySQL执行失败，第151行立即调用die(Issue with your mysql: . mysql_error())终止渲染并暴露错误细节。

面对编码加双引号的复合载体，审计流程应遵循先解包、后定界、再看反馈三步法：首先识别Cookie的Base64格式并定位base64_decode调用；其次逐行追踪解码变量在进入SQL前是否被额外拼接了单引号、双引号或括号；最后检查错误处理是否将底层异常暴露给客户端。白盒核对还要特别关注代码复制留下的细微痕迹（如本关第131行仍错误引用了Less-21.jpg图片资源），确保诊断记录与真实源码一一对应。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-22/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-22/index.php HTTP/1.1
Host: 192.168.216.129
Cookie: uname=RHVtYg==
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml
Connection: close
```

携带登录下发的基线Cookie uname=RHVtYg==访问Less-22/index.php时，页面同样返回HTTP 200并展示User-Agent、来源IP、原始Base64 Cookie值，下方明文输出Dumb的Login name、Password和ID。一个真实的源码细节是页面顶部展示的装饰图片依然是Less-21.jpg而非Less-22.jpg，这是因为作者复制了第21关已登录分支后忘了替换图片路径。若把其他账号名进行Base64编码放入Cookie，系统同样会跳过密码认证直接返回对应账号资料。

2、输入源与前置逻辑定位。Less-22/index.php第12行和第16行继续存在两次include sql-connect.php的冗余代码，未在当前文件显式调用error_reporting(0)。第39行登录表单分支正确引用了images/Less-22.jpg，但第131行已登录分支却错误引用了images/Less-21.jpg。第89行下发Base64 Cookie后，第90行紧接着调用header(Location: index.php)（与第21关将header放在第100行不同，此处位于echo I LOVE YOU COOKIES之前，但第88行仍输出了一段font标签）。第205行到第208行记录到Less-22/result.txt的依然是第144行解码后的明文$cookee。

3、核心汇聚点白盒审计。核心汇聚点位于第144行到第147行：第144行base64_decode解码得到$cookee，第145行执行字符串拼接得到双引号包裹的$cookee1，第147行将其直接写入users表SELECT查询的WHERE username条件并附加LIMIT单行限制。由于MySQL默认未启用ANSI_QUOTES模式，双引号充当字符串字面量定界符，因此对含未配对单引号的字符串做Base64编码后放入Cookie不会破坏语法，只有含未配对双引号（或末尾反斜杠）的Base64编码串才会打破词法边界并触发第151行的die(mysql_error())。另外，第134行裸输出UA与第142行裸输出原始Base64 Cookie仍构成反射XSS风险面。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：以下为依据Less-22/index.php源码整理的Base64与双引号定界对照记录，不含攻击载荷。

[对照1] 合法基线Cookie（Cookie: uname=RHVtYg==，解码为Dumb）
  执行路径：解码为Dumb，拼接双引号后合法匹配users表记录
  页面特征：HTTP 200，顶部显示Less-21.jpg（源码复用瑕疵），明文回显Dumb资料

[对照2] 将含未配对单引号的测试串Base64编码后放入Cookie
  执行路径：解码后单引号处于第145行拼接的双引号字面量内部，不破坏SQL语法
  页面特征：无数据库报错，输出slap1.jpg（容易让只测单引号的审计误判安全）

[对照3] 将含未配对双引号的测试串Base64编码后放入Cookie
  执行路径：解码后双引号提前闭合$cookee1左侧边界，引发SQL解析错误
  页面特征：触发第151行die函数，中断渲染并输出MySQL语法错误提示

[对照4] 将未编码的明文字符串直接写入Cookie
  执行路径：base64_decode按Base64规则误解出乱码字节
  页面特征：查无匹配记录，显示slap1.jpg

[对照5] Cookie三关横向对照矩阵（Less-20至Less-22）
  Less-20：明文Cookie，单引号包裹，无括号
  Less-21：Base64 Cookie，单引号包裹，带圆括号
  Less-22：Base64 Cookie，双引号包裹，无括号（已登录页复用Less-21.jpg）

[附加缺陷核查]
  缺少服务端Session与签名校验、Cookie缺少安全属性、存在XSS回显面与result.txt明文记录
```

5、工程级修复与安全加固。本关的工程级修复与第20、21关保持统一标准并彻底收口。首先弃用客户端Base64用户名Cookie，改为服务端Session管理（PHP原生session_start结合随机高熵Session ID），并在登录验证通过时执行session_regenerate_id(true)。其次为会话Cookie统一设置HttpOnly、SameSite与HTTPS环境下的Secure属性，降低XSS窃取与CSRF跨站利用风险。再次将第83行登录查询和第147行资料查询全面改为PDO或mysqli预处理绑定参数，彻底移除第145行手工拼接双引号的写法，也不再在页面中明文回显password字段。最后对HTML输出的UA与用户字段执行htmlspecialchars转义，移除die(mysql_error())直接输出，清理冗余include、未定义变量$row1及result.txt调试日志，并修正第131行错误的Less-21.jpg图片引用。

6、修复后回归验证。修复完成后通过五项回归验证确认闭环。第一，确认登录后仅下发带安全属性的随机Session ID，不再出现RHVtYg==等可逆编码用户名Cookie。第二，将admin等用户名做Base64编码后手动植入Cookie，验证服务端直接拒绝访问并跳转登录界面。第三，在严格编码测试中验证含双引号、单引号与末尾反斜杠的输入全部被安全作为字面数据或非法编码拒绝，零MySQL语法报错。第四，验证已登录页不输出明文password字段且UA回显已完成HTML实体转义。第五，核查退出删除Cookie、图片资源引用及无output_buffering环境下的重定向行为均稳定正常。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只做单引号Base64对照导致漏报双引号注入。

- 现象：记得先给输入做Base64编码，但只编了单引号放进Cookie，看到slap1.jpg便以为第22关已免疫注入。
- 原因：第22关第145行手动用双引号包裹解码值，MySQL默认模式下单引号位于双引号内部属于合法字面字符，不会引发语法异常。
- 解决：对未知后端定界符进行受控排查或白盒审计时，需覆盖单引号、双引号、反斜杠及括号组合，并以源码行核对为准。

2、把已登录页的Less-21.jpg误认为串关或环境故障。

- 现象：明明访问的是Less-22/index.php，登录进去却看见页面中央显示Less-21.jpg图片。
- 原因：这是Less-22/index.php第131行真实存在的源码复制粘贴瑕疵，并未发生URL重定向到第21关。
- 解决：通过Burp Proxy或地址栏确认实际请求路径，结合白盒源码核实静态资源引用后再判断是否属于环境问题。

3、忽略Cookie三关共有的越权本质。

- 现象：逐一对比了明文、Base64单引号与Base64双引号的语法细节，却忘了它们都允许客户端随意冒充他人身份。
- 原因：三关都直接把可逆或明文用户名放进Cookie且缺乏服务端Session校验或签名保护，属于典型伪会话设计。
- 解决：安全架构评审应先审视认证与会话信任边界本身，再落实底层SQL参数化与编码防护。

4、未注意反斜杠在双引号拼接后的转义作用。

- 现象：仅过滤了解码后的双引号字符，以为第145行的双引号定界就不会被打破。
- 原因：如果解码结果以反斜杠结尾，手工拼接在右侧的双引号可能被转义，进而吞并后续SQL文本引起语法错乱。
- 解决：停止手工拼接任何引号，使用预处理语句与绑定参数从底层消除词法冲突。

## 六、问题与解答

**问：第22关在编码和SQL定界上和第21关有什么具体差异？**

答：两关在Cookie传输层完全相同，都使用base64_encode编码用户名写入Cookie，并在已登录分支用base64_decode解码后记录到result.txt。核心差异在于SQL定界符：第21关第146行使用圆括号叠加单引号的双层包裹，而第22关第145行和第147行改为手动拼接双引号包裹且去掉了外层圆括号。此外第22关第131行仍错误引用了Less-21.jpg。

**问：如果把MySQL服务器开启ANSI_QUOTES模式会影响第22关的查询吗？**

答：会产生根本性影响。在开启ANSI_QUOTES模式后，MySQL会把双引号解析为列名或表名等标识符引用符号，而不是字符串字面量定界符。因此第147行WHERE username=$cookee1会把用户输入的用户名当成数据库字段名去寻找，绝大多数正常账号登录请求都会直接报出Unknown column错误而彻底瘫痪。

**问：为什么说Base64加上双引号属于典型的靠晦涩保安全反模式？**

答：靠晦涩保安全指的是依赖隐藏实现细节、使用冷门分隔符或套一层可逆编码来增加分析难度，而不从根本上修复漏洞。第22关既没阻止客户端伪造身份，也没消除字符串拼接，只是在面对不仔细核对的粗放测试时能短暂掩盖问题。真正可靠的工程安全必须遵循柯克霍夫原则，即使源码完全公开，系统在预处理与会话体系保护下依然安全。

**问：为什么在已登录分支中仍保留了未转义的HTTP_USER_AGENT输出？**

答：Less-22/index.php第134行直接把$_SERVER[HTTP_USER_AGENT]拼接进font标签输出到页面，没有调用htmlspecialchars。这说明虽然第22关主要教学目标是Cookie注入，但同一页面还伴随请求头反射XSS隐患。在真实项目审计报告中，应把同页发现的次级风险一并纳入整改清单避免遗漏。

**问：整理第20到22关的Cookie注入治理清单应该包含哪些强制项？**

答：强制治理清单包括六项：第一，用服务端随机Session ID替换明文及Base64用户名Cookie；第二，启用HttpOnly、SameSite与Secure Cookie属性；第三，登录与资料查询全部改用PDO或mysqli预处理绑定参数；第四，严格模式下调用base64_decode（若业务确需编码数据）；第五，移除die(mysql_error())回显与password明文展示；第六，清理result.txt敏感日志与冗余include。

## 七、总结

- 第22关是Base64编码Cookie与双引号手动定界的组合，MySQL默认模式下单引号不会打破其边界。
- 已登录分支第131行仍复用Less-21.jpg属于真实源码复制痕迹，排查应以实际请求路由和源码为准。
- 可逆编码与非主流定界符属于靠晦涩保安全反模式，不能替代参数化查询与服务端会话管理。
- Less-20至Less-22三关共同警示：绝不能把用户名直接写入Cookie当作无签名无状态身份凭证。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP会话管理指南](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
