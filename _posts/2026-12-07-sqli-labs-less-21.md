---
layout: post
title: SQLi-Labs第21关CookieBase64括号单引号报错注入Writeup
date: "2026-12-07 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, cookie-injection, base64, error-based, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第21关CookieBase64括号单引号报错注入（目录：`Less-21/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-21`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater（含Decoder模块）、浏览器DevTools应用面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第21关
- 请求方式与参数：HTTP POST登录与Base64编码Cookie请求头，核心参数为登录表单uname/passwd（受check_input保护）及经base64_encode编码的Cookie字段uname
- 核心关注点：base64_decode解码后的Cookie直接拼入圆括号加单引号SELECT查询，失败时die输出mysql_error
- 考点：Base64编码不等于安全加密或转义、括号单引号双层定界识别、解码前后观测与日志差异、服务端Session与参数化改造

## 三、解题思路

第21关在Cookie注入的基础上增加了一层Base64编码包装，HTML标题标明为复杂字符串型Cookie报错注入。在真实业务审计中，经常见到开发者把用户名、用户ID或JSON状态对象用Base64编码后放进Cookie或请求参数，误以为这样就能防止用户看懂、篡改或注入特殊字符。本关正用于建立一个清晰的安全认知：Base64只是一种无密钥的可逆数据编码格式，既不提供机密性也不提供完整性，更不能阻断SQL注入。

对比Less-20/index.php可见，第21关登录分支在第88行改用setcookie下发经base64_encode编码后的username并设置一小时过期时间，并注意此处第100行的header跳转被移到了echo图片之后。在已携带Cookie的else分支中，第142行先打印原始Base64字符串，随后第144行调用base64_decode($cookee)还原明文，紧接着第146行将还原后的值直接拼入users表查询条件（WHERE username由圆括号和单引号双层包裹并附加LIMIT单行限制）。失败时第150行同样调用die直接打印mysql_error返回值。

看到Cookie或参数值结尾带有等号或仅由大小写字母、数字与加号斜杠构成时，审计人员应第一时间识别出Base64编码特征，并在白盒源码中追查base64_decode之后的数据流向。重点核查两件事：解码前是否存在基于HMAC等密钥的签名验证；解码后的明文在进入SQL、反序列化或HTML模板前是否执行了参数化与上下文编码。另外本关源码没有显式写error_reporting(0)，仅依赖sql-connect.php中的@error_reporting(0)抑制警告。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-21/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-21/index.php HTTP/1.1
Host: 192.168.216.129
Cookie: uname=RHVtYg==
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml
Connection: close
```

使用基线账号Dumb登录后，服务端下发的Cookie为uname=RHVtYg==（即Dumb的标准Base64编码）。浏览器再次携带该Cookie访问Less-21/index.php时，页面先显示Base64编码串RHVtYg==，后端解码得到Dumb后查库并在下方明文回显Dumb的Login name、Password和ID。若客户端把admin进行Base64编码替换该Cookie，系统同样会直接信任并显示admin账号资料。

2、输入源与前置逻辑定位。第12行和第16行同样存在重复include(../sql-connections/sql-connect.php)的问题，而本关自身未直接调用error_reporting(0)。登录表单字段仍由第47行到第66行的check_input（20字节截断）处理。第88行设置Base64编码后的username作为Cookie值，但第90行到第99行先echo了文字与flag.jpg图片，第100行才执行header(Location: index.php)。第126行读取原始Cookie后，第142行将未转义的原始Cookie直接输出到HTML页面；第144行解码后不仅传入SQL，还在第205行把解码后的值写入Less-21/result.txt。

3、核心汇聚点白盒审计。核心汇聚点位于第144行到第146行：先执行base64_decode解码得到$cookee，随后直接拼入users表SELECT查询的WHERE username圆括号与单引号双层定界结构中并附加LIMIT单行限制。值得注意的是，若绕过Base64编码直接往Cookie里放单引号，base64_decode会忽略非法非Base64字符从而使表层测试看似无反应；但只要把含单引号的字符串先做合法Base64编码再放入Cookie，后端解码后就会原封不动把单引号送入圆括号与单引号双层定界SQL中，触发第150行die(mysql_error())。此外，PHP的base64_decode默认是非严格模式（未传第二个参数true），会自动丢弃非法字符继续解码，容易在边界校验中引发歧义。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：以下为依据Less-21/index.php源码整理的Base64解码流与边界对照记录，不含恶意注入载荷。

[对照1] 合法基线Cookie（Cookie: uname=RHVtYg==，解码为Dumb）
  执行路径：base64_decode还原为Dumb，SELECT命中记录
  页面特征：HTTP 200，显示RHVtYg==，并明文回显Dumb的账号、密码与ID

[对照2] 直接在Cookie中写入未编码明文（如uname=Dumb）
  执行路径：base64_decode将Dumb当作Base64数据解出乱码字节
  页面特征：无法匹配users表任何记录，输出slap1.jpg图片（容易让初学者误判防住了）

[对照3] 把含未配对单引号的测试串进行Base64编码后放入Cookie
  执行路径：base64_decode忠实还原出单引号字符，破坏第146行括号与单引号定界
  页面特征：触发第150行die函数，输出MySQL语法错误提示（含圆括号上下文线索）

[对照4] 在Cookie中填入非法Base64字符（非字母数字加斜杠等号）
  代码行为：base64_decode未开启strict参数，默认跳过非法字符尝试解码剩余部分
  审计结论：宽松解码行为可能绕过前置按原始字符设计的简单黑名单过滤

[对照5] 第20关与第21关关键差异对照
  Less-20：明文Cookie，SQL无括号单引号包裹，result.txt记原始值
  Less-21：Base64 Cookie，SQL圆括号叠加单引号包裹，result.txt记解码值

[附加缺陷核查]
  第142行裸输出原始Cookie与第134行裸输出UA构成XSS面；第189行删除分支引用未定义$row1
```

5、工程级修复与安全加固。治理本关需从会话架构和解码边界两方面彻底整改。第一，弃用Base64编码用户名作为身份凭证的错误设计，改用PHP服务端Session机制（高熵随机Session ID存储于带HttpOnly、SameSite和Secure属性的Cookie中），用户身份标识仅保存在服务端$_SESSION中。第二，如果某些非敏感业务确实需要传递Base64编码令牌，必须采用先验签后解码的策略（如HMAC-SHA256校验或标准JWT库配合严格算法白名单），并在调用base64_decode时将第二个参数设为true开启严格模式。第三，无论Cookie是否经过解码或验签，进入第146行SQL前都必须改用PDO或mysqli预处理语句绑定参数，并停止向页面明文回显password字段。第四，对第134行UA与第142行原始Cookie输出执行htmlspecialchars转义，移除die(mysql_error())直接输出，修正header前echo与重复include问题，清理result.txt调试日志。

6、修复后回归验证。回归验证按五个检查项执行。第一，确认登录后下发的Cookie为随机不可预测会话标识，不再是任何用户名的Base64编码串，且带有HttpOnly与SameSite属性。第二，将合法用户名经Base64编码后手动写入Cookie访问页面，系统必须拒绝该伪造凭据并要求重新登录。第三，向任意业务中允许Base64编码的测试字段提交含单引号编码串与非法字符，验证严格解码拦截或预处理安全处理均不触发mysql_error报错。第四，确认资料页不再输出明文password且所有回显字段均已完成HTML实体转义。第五，核查退出删除Cookie流程与无output_buffering环境下的重定向行为均正常无警告。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误把Base64编码当作加密或防注入措施。

- 现象：看到Cookie变成类似RHVtYg==的乱码字符串，便认为普通用户看不懂且无法构造特殊字符。
- 原因：Base64是完全公开、无密钥、可逆的编码方案，任意工具都能一键编解码，解码后原始单引号等特殊字符会原样进入SQL。
- 解决：严禁依赖编码实现机密性或安全性；会话凭据依赖服务端随机Session或密码学签名，SQL安全依赖预处理绑定参数。

2、直接往Cookie写明文单引号导致误判安全。

- 现象：未对测试输入做Base64编码就直接塞进Cookie，结果只看到slap1.jpg无报错，误以为漏洞不存在。
- 原因：后端先执行base64_decode，直接写入的明文单引号会被当作非法Base64字符直接丢弃，根本没有到达第146行SQL。
- 解决：审阅白盒源码或识别编码特征后，应先还原服务端真实的解码管道再设计对应的受控边界对照。

3、忽视base64_decode默认非严格模式的隐患。

- 现象：认为只要在WAF或前置过滤里拦截Base64之外的非法字符就能确保安全。
- 原因：PHP中base64_decode未传strict=true时会悄悄忽略混杂其中的空格或符号，使攻击者可用宽松解码特性绕过表层特征规则。
- 解决：调用base64_decode时应始终传入第二个参数true并在返回false时拒绝请求，同时在数据库层坚持参数化。

4、忘记第21关SQL中新增了外层圆括号。

- 现象：沿用第20关的单引号假设解读第150行MySQL报错信息时感到疑惑。
- 原因：第21关第146行相比第20关第147行额外增加了一对外层圆括号，形成username=(单引号cookee单引号)。
- 解决：即使系列关卡界面几乎相同，也要逐关核对真实SQL构造行，确认定界符与日志记录位置差异。

## 六、问题与解答

**问：Base64编码、加密和哈希三者在安全用途上有什么本质区别？**

答：Base64编码没有密钥，人人都能随意可逆还原，仅用于让二进制数据安全通过文本协议传输，不提供任何安全保护。加密（如AES）依赖密钥保证机密性，只有持钥者才能解密，适合保护需要还原的敏感数据。哈希（如SHA-256、password_hash）是单向不可逆摘要，用于校验完整性或安全存储口令。绝不能把Base64混同于加密或哈希。

**问：为什么WAF经常无法拦截第21关这类经过Base64编码的注入请求？**

答：因为经过Base64编码后的传输字符串只包含英文字母、数字、加号、斜杠与等号，外观上完全不包含单引号、圆括号或SQL关键字。如果边界WAF没有配置针对该特定Cookie键的解码检测策略，规则引擎就看不到解码后真正的特殊字符，因此容易直接放行。这也再次说明服务端代码层的预处理参数化才是不可替代的根本防线。

**问：第21关第205行记录到result.txt里的Cookie值和第20关有什么不同？**

答：在第20关中，程序没有对Cookie做任何编码处理，直接把原始$_COOKIE[uname]写入result.txt。而在第21关中，第144行先把$cookee覆盖赋值为了base64_decode($cookee)的解码结果，所以第205行写入result.txt的实际上是解码后的字符串内容而非客户端发来的原始Base64字符串，审计日志排查时需特别留意这一点。

**问：如果把Cookie里的Base64值换成AES加密密文能彻底解决安全问题吗？**

答：单纯换成加密密文且缺乏认证标签（如HMAC或GCM模式）仍可能面临密文篡改、重放攻击或密钥泄露风险，更何况一旦服务端密钥管理不当后果严重。即便使用了安全的认证加密（如AES-GCM）存放用户名，从工程复杂度看也不如直接使用PHP服务端Session配合随机Session ID简单稳健，且解密后入库依然必须使用预处理语句。

**问：第21关源码第100行的header跳转写在echo之后有哪些实际影响？**

答：在第21关第90行到第100行中，程序先echo了提示文字与flag.jpg图片标签，最后才执行header(Location: index.php)。只要服务器关闭了output_buffering，第88行的setcookie和第100行的header都会失败并报出headers already sent警告（虽然后者可能被sql-connect.php中的@error_reporting抑制），导致用户无法正常进入已登录分支。

## 七、总结

- Base64仅是无密钥的可逆传输编码，既不能防止客户端篡改越权，也不能阻止解码后的SQL注入。
- 第21关相比第20关增加了Base64编解码层与SQL外层圆括号，result.txt记录的则是解码后的明文值。
- 调用base64_decode应开启严格模式（第二参数true），且任何解码后的外部数据入库前仍必须使用预处理绑定参数。
- 彻底修复Cookie会话安全需迁移至服务端随机Session体系，并配置HttpOnly、SameSite与Secure属性。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP会话管理指南](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
