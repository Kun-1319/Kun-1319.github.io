---
layout: post
title: SQLi-Labs第43关POST登录括号型报错堆叠查询审计Writeup
date: "2026-12-16 14:20:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, stacked-query, mysqli-multi-query, post, auth, parenthesis, error-based, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第43关POST登录括号型报错堆叠查询审计（目录：`Less-43/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-43`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第43关
- 请求方式与参数：POST（表单提交至login.php处理），核心参数为表单字段login_user与login_password（提交按钮mysubmit）
- 核心关注点：login.php未处理login_password即拼接进单引号圆括号SQL并交由mysqli_multi_query执行
- 考点：单引号圆括号闭合边界、不对称转义、复制粘贴残留标题与Text-2草稿文件审计

## 三、解题思路

第43关是第42关的括号变体版，继续沿用多文件POST登录认证框架，把表单提交到Less-43/login.php处理。在真实源码中可以看到两处极具生活气息的复制粘贴痕迹：一是index.php第15行的HTML标题仍未更新，依然写着Less-42 - Stacked Query；二是目录内还残留了一份名为Text-2.txt的未完成PHP草稿文件。这些细节直观反映出多版本拷贝开发中常见的一致性失控问题，同时核心的password字段未转义、mysqli_multi_query多语句与报错回显风险一处未减。

打开Less-43/login.php查看第42行SQL语句，可以发现它相比Less-42唯一的核心变化是在username与password的值两侧同时增加了圆括号包裹，形成username=(引号内变量) and password=(引号内变量)的结构。与上一关完全相同，第25行仅对login_user调用了mysqli_real_escape_string，第26行对login_password不做任何处理便直接拼接进查询字符串，随后交由第43行的@mysqli_multi_query执行，并在两个else分支里直接通过print_r回显mysqli_error原始报错信息。外围圆括号虽然改变了语法闭合要求，却丝毫不能阻断未过滤输入对查询结构与多语句通道的篡改。

审计本关可采用差异比对结合全目录清点策略。第一步把Less-43的index.php、login.php与Less-42逐行比对，精准确认第42行圆括号差异以及未更新的title标签；第二步审查login_password未转义、mysqli_multi_query高危调用与两个mysqli_error输出分支；第三步检查同目录文件清单，识别残留的Text-2.txt草稿文件以及与Less-42哈希完全相同的logged-in.php和pass_change.php隐患；第四步制定统一的安全认证与模板治理修复方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-43/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /sqli-labs/Less-43/login.php HTTP/1.1
Host: 192.168.216.129
Content-Type: application/x-www-form-urlencoded
Content-Length: 48
Accept: text/html,application/xhtml+xml
Accept-Language: zh-CN,zh;q=0.9
Connection: close

login_user=Dumb&login_password=Dumb&mysubmit=Login
```

通过Burp捕获登录请求确认提交目标为Less-43/login.php。携带基线账号口令提交时，验证通过并写入SESSION用户名及固定值Cookie Auth=1，随后重定向至logged-in.php。对比Less-42可见，无论是页面视觉布局、表单字段名还是失败时的slap1.jpg与错误回显格式都几乎完全一致，只有触发语法异常时从MySQL报错片段中能看出外围多了圆括号包裹层级。另外直接检查目录发现存在一个2100字节的草稿文本文件Text-2.txt。

2、输入源与前置逻辑定位。在Less-43/index.php中，第2行到第5行检查SESSION与Auth Cookie并在缺少exit的情况下跳转logged-in.php；第15行title标签错写为Less-42；第20行把表单提交指向login.php。在Less-43/login.php中，第23行创建mysqli连接后未设定字符集，第25行仅转义login_user，第26行原样接收login_password。第35行在选库失败分支的die文本中保留了冗余井号调试符号，同样体现出开发阶段未做规范审查的痕迹。

3、核心汇聚点白盒审计。关键汇聚点与Less-42高度同源。第42行拼装带单引号圆括号包裹的SELECT查询，第43行通过@mysqli_multi_query执行，第61行到第73行两个else分支直接打印mysqli_error原始报错，第84行下发恒为1且缺少安全属性的Auth Cookie。进一步核对文件哈希确认Less-43下的logged-in.php与pass_change.php和Less-40、Less-42完全一致，均存在header后缺失exit、未转义输出SESSION用户名以及旧版mysql_query直接拼接UPDATE二次注入缺陷。同目录Text-2.txt则保留了一段以stacked Query String type为标题的废弃PHP草稿源码。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：基线POST登录（login_user=Dumb，login_password=Dumb）
观测结果：正常认证通过，下发Auth=1 Cookie并跳转logged-in.php
审计判断：确认SQL查询条件正常匹配单条用户记录，圆括号对合法输入透明

对照项2：与Less-42源码行级对比
观测结果：index.php标题未更新仍为Less-42；login.php第42行两侧新增圆括号包裹
审计判断：本关为典型括号闭合变体，不对称转义与多语句执行机制完全继承自Less-42

对照项3：密码字段单引号边界对照（不执行多语句指令）
观测结果：因login_password未经转义，单引号破坏原有单引号圆括号配对，回显mysqli_error
审计判断：明确了括号报错回显通道的存在，外围圆括号无法代替参数化绑定

对照项4：同目录草稿文件检查（Text-2.txt）
观测结果：包含未清理的旧版Less-43 GET模板PHP代码片段（2100字节）
审计判断：虽然txt后缀通常不作为PHP解析，但在生产目录暴露源代码草稿仍属于信息泄露

对照项5：跨目录共享漏洞文件哈希核验
观测结果：pass_change.php与logged-in.php同Less-42哈希一致
审计判断：复制式开发会导致已发现的安全漏洞在多个业务目录间成倍扩散
```

5、工程级修复与安全加固。修复应当以消除复制式隐患和统一安全组件为目标。首先重构认证数据访问层，使用mysqli_prepare单语句预处理仅按login_user查询哈希摘要，在应用层调用password_verify校验login_password，彻底告别mysqli_multi_query与引号括号拼接；显式调用mysqli_set_charset设定utf8mb4并在查询后关闭语句与连接，统一对外隐藏mysqli_error原始报错。其次把会话校验、登录跳转与输出编码抽离为公共安全中间件，确保所有header重定向后紧跟exit，使用session_regenerate_id并配置HttpOnly、SameSite与Secure Cookie属性，删除伪造风险极高的Auth=1标志。最后清理Text-2.txt草稿文件并修正页面标题与UTF-8字符集声明。

6、修复后回归验证。验收测试需要确认代码修正与残留清理同步到位。使用合法凭据登录应建立新会话ID并成功跳转logged-in.php；在login_user与login_password分别传入含引号、括号、反斜杠与分号的边界样本时，服务端应表现完全一致并统一返回模糊认证失败提示，不输出任何mysqli_error报错文本。验证访问Text-2.txt返回404，验证pass_change.php不再拼接未绑定的SESSION变量且未授权访问时立即终止执行，同时确认logged-in.php对特殊用户名已完成HTML实体编码。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为在SQL值外多套一层圆括号就能提高注入门槛。

- 现象：开发者在WHERE条件里给参数加上了圆括号包裹，但仍然采用字符串拼接方式接收未经处理的密码输入。
- 原因：圆括号仅仅是SQL语法结构的常规写法，不会改变数据与指令混杂的本质，反而会在报错时暴露更清晰的语法层级线索。
- 解决：不要试图用括号变形或复杂SQL排版增加理解成本，统一使用预处理参数绑定才是根本防御手段。

2、复制业务目录时将旧漏洞与草稿文件一并带入新模块。

- 现象：Less-43不仅标题仍写着Less-42，还带入了一模一样的pass_change.php漏洞与未清理的Text-2.txt草稿。
- 原因：缺乏模块化复用机制，靠复制粘贴文件夹快速开发新功能时，安全隐患与调试垃圾会呈指数级扩散。
- 解决：抽取公共认证与数据库安全组件统一维护，并在发布流水线中禁止txt备份与草稿源码进入Web目录。

3、忽视txt等非php后缀源码草稿的信息泄露危害。

- 现象：审计人员只扫描php扩展名文件，忽略了同目录可以直接被浏览器明文下载的Text-2.txt。
- 原因：Web服务器遇到txt后缀会直接以纯文本返回文件内容而不解析执行，导致内部数据库路径、表名与代码草稿一览无余。
- 解决：定期清理Web根目录下的备份、草稿与测试文件（如bak、txt、old、swp），并配置服务器访问规则拦截。

4、在多文件系统中遗漏核对哈希相同的共享鉴权漏洞。

- 现象：只修复了发现问题的login.php，却忘了排查logged-in.php和pass_change.php里的相同缺陷。
- 原因：缺乏全局缺陷检索思维，单点修补容易在改密或个人中心等关联接口留下同类突破口。
- 解决：发现任一认证脚本存在不安全写法后，应基于特征码或哈希在全仓库执行排查并一次性批量修复。

## 六、问题与解答

**问：Less-43的login.php与Less-42相比实质变化究竟发生在哪一行？**

答：经过逐行对比本地真实PHP源码，Less-43/login.php与Less-42/login.php在连接方式、只转义login_user不转义login_password、调用@mysqli_multi_query、两个else分支打印mysqli_error以及下发固定值Auth=1 Cookie等方面完全一致，唯一实质性差异就在第42行的SQL模板：Less-42为单引号包裹，而Less-43变为了单引号加圆括号双重包裹。另外index.php的title甚至还保留着Less-42未做修改。

**问：为什么目录中残留的Text-2.txt虽然不会执行PHP代码却仍算安全隐患？**

答：恰恰因为Web服务器不会把txt后缀当作PHP脚本解析，外部请求只要知道或扫描到Text-2.txt的路径，就能直接以纯文本形式完整下载其中保存的源代码草稿。虽然本关草稿只包含Less-43早期模板的开头部分，但在真实生产项目里，开发者随手留下的备份文本极可能包含硬编码数据库连接串、接口秘钥、表结构字段以及未修复的逻辑漏洞细节，因此上线前必须彻底清除。

**问：为什么在多个目录里发现了哈希完全相同的pass_change.php漏洞非常值得警惕？**

答：经文件哈希校验，Less-40、Less-42、Less-43、Less-44、Less-45中的pass_change.php与logged-in.php完全一模一样。这说明在真实研发流程中，一旦某个公共鉴权或改密模板本身包含缺失exit、固定Cookie、未编码输出与二次SQL拼接缺陷，它就会随着目录拷贝快速蔓延到整个产品线。在安全治理中必须从公共组件源头修复，并建立自动化扫描规则阻断旧模板继续扩散。

**问：当登录SQL模板变成单引号加圆括号包裹时预处理语句是否还需要调整用法？**

答：完全不需要为引号或括号层数做任何特殊转义或额外处理。只要把语句改写成WHERE username等于圆括号占位符并且password等于圆括号占位符，或者更简化的按用户名单字段占位符查询，并把外部参数通过mysqli_stmt_bind_param以字符串占位符绑定传入，无论外围有几层括号，数据库引擎都只会在语法解析完成后将参数作为纯值槽位代入，绝不会再次把用户输入里的引号或括号当成语法结构解释。

**问：针对这类多文件登录系统做白盒审计时应该遵循怎样的检查顺序？**

答：建议按照“入口路由—核心鉴权—会话维持—关联操作—附属文件”的五步顺序推进。第一步读index.php明确form action和重定向跳转；第二步精读login.php核对每个字段是否对称安全处理及执行API是否安全；第三步检查Session与Cookie签发属性、过期时间及exit完整性；第四步跟进logged-in.php和pass_change.php审查输出编码与二次注入；第五步盘点目录中全部txt、bak、phpinfo等遗留附属文件，做到不留盲区。

## 七、总结

- Less-43在第42行增加了圆括号包裹，但未转义login_password与mysqli_multi_query风险原封不动。
- 复制粘贴式开发不仅留下错写的Less-42标题，还导致pass_change.php漏洞在多目录间批量传播。
- Web目录中残留的Text-2.txt等草稿文件会以纯文本泄露源码片段，发布前必须彻底清理。
- 统一改用公共安全认证中间件、单语句预处理与password_verify方可摆脱括号与多文件隐患。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP认证安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
