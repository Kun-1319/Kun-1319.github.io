---
layout: post
title: SQLi-Labs第17关POST密码重置UPDATE报错注入Writeup
date: "2026-12-06 14:20:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, update-query, password-reset, error-based, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第17关POST密码重置UPDATE报错注入（目录：`Less-17/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-17`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第17关
- 请求方式与参数：HTTP POST密码重置表单，核心参数为请求体字段uname（受check_input保护）与passwd（未经过任何校验或转义）
- 核心关注点：非对称校验导致的UPDATE语句password字段单引号拼接与mysql_error报错输出
- 考点：非对称输入校验识别、check_input函数缺陷审计、UPDATE语句报错注入面、密码重置流程身份核验缺失与明文日志风险

## 三、解题思路

第17关从登录查询切换到了密码重置业务场景，页面标题标明为UPDATE语句报错型注入，顶部显示PASSWORD RESET提示。在真实Web应用中，安全漏洞往往并非因为开发者完全没有安全意识，而是只保护了自以为危险的主字段（如用户名），却遗漏了后续写入数据库的其他表单字段（如新密码）。这种非对称防御失效以及缺少身份鉴权的密码重置逻辑，在企业安全审计中极具代表性。

Less-17/index.php第39行到第64行专门定义了check_input函数，先对输入做15字节截断，再视magic_quotes_gpc状态调用stripslashes，接着非纯数字时调用mysql_real_escape_string并用单引号包裹，纯数字时则执行intval转整数。然而第71行只对uname调用了check_input，第73行却把POST数组中的passwd原封不动赋给局部变量。当第84行的SELECT语句成功查询到有效用户名后，第94行直接将未清洗的passwd拼入UPDATE users SET password = 单引号变量passwd单引号的赋值处（WHERE子句按row1定位目标行）；若UPDATE抛出错误，第100行到第106行会直接打印mysql_error返回值。

审计此类两阶段业务逻辑（先SELECT验证对象存在性，再执行UPDATE或INSERT修改状态）时，必须绘制完整字段级污点传播图，逐个核对每个进入SQL的参数是否都经过同等强度的保护。同时还要审视业务授权链条：为什么用户仅凭提交一个已知用户名就能直接覆盖该账号密码而无需原口令、邮件令牌或会话验证？此外还要仔细检查check_input函数本身在截断长度、纯数字类型转换与旧版转义函数上的边界缺陷。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-17/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /sqli-labs/Less-17/index.php HTTP/1.1
Host: 192.168.216.129
Content-Type: application/x-www-form-urlencoded
Content-Length: 36
Origin: http://192.168.216.129
Referer: http://192.168.216.129/sqli-labs/Less-17/
Connection: close

uname=Dumb&passwd=Dumb&submit=Submit
```

提交已存在的基线账号Dumb和合法新密码Dumb（保持与初始密码一致避免破坏后续关卡基线）后，服务端返回HTTP 200并输出images/flag1.jpg，无错误提示。提交不存在的用户名时，第84行SELECT未查到记录，程序跳过UPDATE语句，直接进入else分支并渲染images/slap1.jpg。注意，由于没有身份认证环节，只要用户名存在就会直接改写数据库中的password记录。

2、输入源与前置逻辑定位。表单第18行到第26行使用POST提交uname与passwd两个字段，其中标签明示passwd为New Password。第39行到第64行的check_input函数包含四个步骤：非空时用substr截取前15个字节；若开启magic_quotes_gpc则stripslashes去斜杠；通过ctype_digit判断为非纯数字时调用mysql_real_escape_string并加单引号；否则调用intval返回无引号整数。第71行执行uname=check_input，使第一步SELECT具备基础转义保护；但第73行直接读取原始passwd，造成严重遗漏。第77行到第80行还会把User Name与New Password明文写入Less-17/result.txt，产生严重的敏感口令泄露风险。

3、核心汇聚点白盒审计。第84行在users表按username=$uname并附加LIMIT单行限制查询username与password，仅用于校验用户名是否存在并取出规范用户名row1。此处有一个隐蔽细节：如果提交纯数字uname，check_input返回无引号整数，会导致MySQL把varchar类型的username列隐式转换为数字进行比对（例如数字开头的用户名可能触发非预期匹配）。真正的注入汇聚点在第94行：UPDATE语句设置password为单引号包裹的原始passwd，再以单引号包裹的row1限定WHERE username条件，其中passwd未经任何处理直接落入单引号字面量。第100行到第106行检查mysql_error()，一旦UPDATE报错即直接用print_r输出底层错误信息，随后第115行无论UPDATE是否成功仍会继续输出images/flag1.jpg。同时注意，密码长度受users.password列定义varchar(20)制约，但SQL解析本身在截断写入前就已执行。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：以下为依据Less-17/index.php源码整理的白盒污点对照与边界记录，使用基线值保持环境稳定，未执行破坏性改密或恶意注入载荷。

[对照1] 存在用户名与合法口令（uname=Dumb，passwd=Dumb）
  执行路径：check_input保护SELECT命中Dumb，随后执行UPDATE将密码更新为Dumb
  页面特征：HTTP 200，无错误文本，输出images/flag1.jpg

[对照2] 不存在的用户名（uname=NoSuchUser，passwd=TestPass）
  执行路径：SELECT返回0行，根本不会触达第94行的UPDATE汇聚点
  页面特征：HTTP 200，输出images/slap1.jpg，passwd中的任何异常字符都不会触发报错

[对照3] 用户名含未配对单引号（测试check_input保护边界）
  执行路径：check_input对uname调用mysql_real_escape_string并加单引号
  页面特征：SELECT正常执行无语法错，返回0行，输出slap1.jpg

[对照4] 存在用户名且passwd含未配对单引号（非对称漏洞对照）
  执行路径：SELECT命中Dumb后进入第94行，原始passwd破坏UPDATE单引号配对
  页面特征：第103行直接回显MySQL语法错误提示，同时第115行仍渲染flag1.jpg

[对照5] 超长用户名边界（超过15个字节）
  代码行为：第44行调用substr对输入按前15个字节直接截断，多字节字符可能出现乱码截断

[对照6] 纯数字用户名边界（ctype_digit为真分支）
  代码行为：第61行intval返回无引号整数，触发MySQL varchar到numeric隐式类型转换

[逻辑漏洞核查]
  整个密码重置接口缺少原密码验证、会话校验与一次性重置令牌，构成未授权改密高危逻辑缺陷
```

5、工程级修复与安全加固。本关需要同时修复SQL注入、业务逻辑鉴权缺失与敏感日志泄露三类问题。第一，对SELECT与UPDATE两条语句全面改用PDO或mysqli预处理语句与绑定参数，彻底抛弃易出错的自定义check_input函数，避免因字段遗漏、15字节截断或数字隐式转换引发新隐患。第二，重建安全的密码重置流程：要求已登录用户先验证当前旧密码，或针对忘记密码场景发放高熵、一次性、短时有效的签名令牌，并与目标用户ID在服务端绑定核验，绝不允许仅凭用户名直接改密。第三，新密码存入数据库前必须使用password_hash计算慢哈希，严禁明文存储；并移除第103行面向前端的mysql_error输出。第四，删除第77行到第80行向result.txt写入明文New Password的代码，避免重置凭据直接落盘。

6、修复后回归验证。修复后应在受控测试环境验证五项指标。第一，未携带有效会话或重置令牌时提交uname与passwd，请求必须被鉴权层拒绝，数据库password列保持不变。第二，在合法鉴权上下文下更新口令，数据库内应存入password_hash哈希串而非明文。第三，使用包含单引号等特殊字符的合法复杂密码进行重置，UPDATE应成功写入且无任何MySQL语法报错，验证复杂口令与参数化兼容性。第四，测试纯数字与超过15字节的用户名边界，确认不再发生隐式类型转换与字节截断异常。第五，核查Less-17/result.txt确认无明文新密码写入。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只验证不存在用户名导致漏判UPDATE注入点。

- 现象：拿随机用户名和异常passwd测试时页面只显示slap1.jpg，误以为新密码字段也已受到转义保护。
- 原因：第94行UPDATE语句嵌套在第89行if($row)分支内，只有提供真实存在的用户名才会执行到含有注入隐患的passwd拼接点。
- 解决：进行代码审计时必须梳理完整分支前置条件，并在受控环境中使用已存在的基线账号触发后半段代码路径。

2、以为写了check_input就万无一失。

- 现象：在顶部看到定义了check_input安全函数就放松警惕，忽略第73行漏调该函数的事实。
- 原因：非对称校验是手工防御最常见的死角，本关只对uname调用了check_input而漏掉了passwd，同时该函数自身还存在截断与无引号整数问题。
- 解决：用全链路预处理参数绑定替代手工逐字段调用自定义转义函数，并借助SAST工具核查每一处SQL参数来源。

3、把密码列长度varchar(20)误当成安全限制。

- 现象：认为数据库users表password字段最多存20字符就能阻止长语句注入。
- 原因：SQL语法解析发生在数据写入列之前，不管列定义长度是多少，未转义的输入都会在解析阶段改变UPDATE语义并触发报错。
- 解决：字段长度限制只能作为数据校验辅助，不能替代预处理语句；同时使用哈希存储密码需将列长度扩展到至少255字符。

4、忽略密码重置缺少身份核验的高危逻辑漏洞。

- 现象：修复了UPDATE SQL注入之后，却忽略了任何人输入admin就能直接改掉管理员密码。
- 原因：Less-17/index.php缺少原口令校验、登录态检查及一次性重置令牌验证，业务流程本身存在未授权账户接管风险。
- 解决：同步按照OWASP认证安全规范重构密码重置流程，确保身份验证、令牌时效和审计通知完备。

## 六、问题与解答

**问：为什么第17关明明写了check_input函数还是存在SQL注入风险？**

答：核心原因在于非对称防御与调用遗漏。根据Less-17/index.php第71行与第73行，作者只把POST字段uname传进了check_input函数，从而保护了第84行的SELECT查询；而第73行的passwd变量完全没有经过任何校验或转义，并在第94行直接拼接进UPDATE语句的单引号内部。只要第84行命中有效用户，passwd就会变成无防护的注入面。

**问：check_input函数里用intval处理纯数字输入隐藏了什么隐患？**

答：当用户输入全数字时，ctype_digit返回真，check_input第61行调用intval并刻意不加单引号包裹，导致第84行变成username=数字的无引号比较。在MySQL中，把字符串列username与整数直接比较会触发隐式类型转换，比如以数字开头或全为前导零的字符串可能与预期不符，同时造成索引失效，正确做法是对字符串列始终绑定字符串参数。

**问：为什么UPDATE报错时页面仍然会显示flag1.jpg图片？**

答：观察Less-17/index.php第89行到第116行可以看到，第100行到第106行只是用if(mysql_error())条件判断是否打印错误信息，打印完毕后既没有return也没有放进else分支排斥后续逻辑，因此代码会继续向下执行到第115行并渲染images/flag1.jpg。这在工程中属于典型的错误处理未中断业务流程缺陷。

**问：为什么复杂密码本来就应该允许包含单引号等特殊字符？**

答：现代强密码策略鼓励用户使用大小写字母、数字及多种符号组合以提升口令熵值。如果为了防SQL注入而禁止用户在密码中输入单引号或双引号，反而会削弱密码强度并破坏正常体验。正确做法是先在应用层对原始密码计算password_hash哈希值，再通过预处理绑定参数安全写入数据库，既保障强密码兼容又彻底消除SQL风险。

**问：真实的生产级密码重置接口除了参数化查询还必须满足哪些安全要求？**

答：至少需要满足五项安全要求：一是必须验证发起者身份（已登录改密校验旧密码，找回密码校验一次性高熵令牌）；二是重置令牌设置较短有效期并在使用后立即作废；三是对请求来源和目标账号执行频次限制，避免短信或邮件轰炸；四是密码采用慢哈希算法存储并将列宽扩展至足够容纳哈希结果；五是重置成功后主动吊销旧会话并向用户发送异动通知。

## 七、总结

- 第17关典型展示了非对称防御失效：check_input保护了uname的SELECT查询，却遗漏了passwd的UPDATE拼接。
- 只有提交真实存在的用户名才能触发第89行内的UPDATE分支，白盒污点分析必须关注分支前置条件。
- check_input自身存在15字节截断、废弃magic quotes分支以及纯数字无引号隐式类型转换等多重缺陷。
- 密码重置接口还必须同步解决无身份核验改密、报错未中断成功标识以及result.txt明文落盘三大工程隐患。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP认证安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
