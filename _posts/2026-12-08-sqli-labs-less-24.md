---
layout: post
title: SQLi-Labs第24关二次注入与多文件登录改密审计Writeup
date: "2026-12-08 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, second-order, auth, session, mysql, whitebox, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第24关二次注入与多文件登录改密审计（目录：`Less-24/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-24`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools网络面板，VS Code源码审计工具

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第24关
- 请求方式与参数：POST（表单提交与会话跳转联动），核心参数为login.php的login_user与login_password，login_create.php的username与password及re_password，pass_change.php的current_password与password及re_password
- 核心关注点：pass_change.php第38行直接拼接$_SESSION["username"]的UPDATE语句，以及Logged-in.php第26行未转义回显会话用户名
- 考点：二阶SQL注入成因，注册与改密跨请求信任边界，mysql_escape_string与mysql_real_escape_string混用，会话鉴权跳转缺少exit终止

## 三、解题思路

Less-24模拟了一个包含登录、新用户注册、密码修改、忘记密码占位页和失败提示页的完整账号体系，目录中共有8个PHP文件协同工作。与前23关单页面直连查询不同，本关的核心教学目标是展示二次注入的生命周期：不可信输入先在注册入口被转义并写入数据库，数据库存储的是还原后的原始字符，随后用户在另一个功能点触发读取和二次拼接时，代码错误地把会话中的数据库取值当成完全可信数据。

在二次注入模型中，转义函数只解决当前SQL语法层的引号闭合问题，不会修改入库后的语义内容。本关login_create.php使用旧式mysql_escape_string处理注册字段并采用双引号包裹VALUES，login.php使用mysql_real_escape_string读取登录凭据并把数据库返回的username写入$_SESSION["username"]。到了pass_change.php第31行，程序对密码字段做了转义，却对来自会话的$username未做任何参数化绑定或转义处理，从而形成了跨请求的一写一读信任边界断裂。

审计多文件账号流程时，应先画出所有入口页面、表单action目标与Session/Cookie写入读取链路，再按输入源到持久化存储、持久化存储到二次SQL或HTML汇聚点两条路径分别追踪。同时需核查鉴权跳转后是否立刻终止脚本执行，以及login_create.php、login.php、pass_change.php三处在字符集、转义函数和引号风格上是否一致。对于静态页面forgot_password.php与错误页failed.php也应确认是否存在遗漏的后端逻辑。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-24/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /sqli-labs/Less-24/login.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Content-Type: application/x-www-form-urlencoded
Content-Length: 42
Accept: text/html
Accept-Language: zh-CN
Connection: close

login_user=demo_user&login_password=demo12
```

基线交互包含三段标准请求：访问index.php获取登录表单并POST提交至login.php，认证成功后响应设置Auth Cookie值为1并返回302跳转至logged-in.php；在Logged-in.php提交表单时请求落到pass_change.php，成功修改密码后返回提示文本，影响行数不为1时跳转到failed.php。需要注意的是，index.php第4行和login.php第45行跳转目标写作小写logged-in.php，而本地文件名为首字母大写的Logged-in.php，依赖Windows文件系统大小写不敏感特性才能正常命中。

2、输入源与前置逻辑定位。从index.php第20行起，登录表单将login_user与login_password以POST发送至login.php；第50行和第52行分别链接到forgot_password.php和new_user.php。new_user.php第20行将注册表单提交给login_create.php，且第23行回显的$form_title_ns在sql-connect.php第27行被覆盖为Less-24。Logged-in.php第35行把改密与注销表单统一提交给pass_change.php，其中current_password输入框第43行错误地设置为type=text明文显示。forgot_password.php仅展示静态图片pass-forgot.jpg，无密码找回逻辑。

3、核心汇聚点白盒审计。逐文件审计关键汇聚点可见多处防御缺陷。login.php第20至22行对POST参数调用mysql_real_escape_string后拼入单引号SELECT语句，第43行将数据库列$row[1]存入$_SESSION["username"]，第44行设置Cookie有效期3600秒但注释误写为15分钟。login_create.php第25至27行使用已废弃且不感知连接字符集的mysql_escape_string，第30行查重使用单引号而第48行INSERT使用双引号，第49行直接输出mysql_error()暴露表结构信息。pass_change.php第31行直接取$_SESSION["username"]未做任何安全处理并拼入第38行UPDATE语句，且第7至14行及Logged-in.php第3至10行在发送Location头后均未调用exit终止脚本。此外Logged-in.php第26行直接echo会话用户名，叠加了存储型XSS风险。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
# Less-24多文件信任边界与代码路径审计对照表
[阶段1] 注册入库（new_user.php与login_create.php）
  输入形态: 常规用户名样本与含特殊标点用户名概念占位
  处理函数: mysql_escape_string()（不感知连接字符集）
  SQL模板: INSERT INTO users (username与password) VALUES (双引号参数)
  入库状态: 转义符仅保护INSERT语法层，库内保存还原后的原始字符串
  错误出口: 第49行直接输出mysql_error()暴露表结构信息
  代码隐患: 第30行查重用单引号，第48行插入用双引号，风格不一致

[阶段2] 登录鉴权（index.php与login.php）
  输入形态: 与注册阶段一致的测试账号与口令
  处理函数: mysql_real_escape_string()
  会话写入: $_SESSION["username"]写入数据库原始列$row[1]
  Cookie头: Auth设为1，有效期3600秒（注释误写15分钟）
  跳转风险: 跳转目标写作小写logged-in.php且缺少exit终止

[阶段3] 密码修改（Logged-in.php与pass_change.php）
  输入形态: current_password/password/re_password均做转义
  信任盲区: $username取自$_SESSION["username"]，未绑定也未转义
  漏洞SQL: UPDATE users SET PASSWORD=单引号新密码(已转义)WHERE username=单引号会话名(未绑定)AND password=单引号旧密码(已转义)
  校验局限: mysql_affected_rows()仅检查影响行数是否等于1
  前端缺陷: Logged-in.php第43行current_password为明文type=text

[阶段4] 伴生风险与修复核查项
  鉴权脚本: Logged-in.php/pass_change.php/failed.php跳转均缺少exit
  输出编码: Logged-in.php第26行未做HTML实体编码（存储型XSS面）
  占位页面: forgot_password.php仅展示静态图片无找回逻辑
  修复目标: 统一迁移PDO预处理，使用password_hash/password_verify并补齐exit
```

5、工程级修复与安全加固。修复Less-24需要重构整个账号数据访问层并统一安全基线。首先彻底淘汰已废弃的mysql扩展以及mysql_escape_string和mysql_real_escape_string，迁移到PDO或mysqli并使用预处理参数化查询，在注册查重、注册写入、登录校验和密码更新四条SQL中全部通过占位符绑定参数，确保从会话读取的用户名同样走绑定参数而非字符串拼接。其次密码不得明文存储或比对，应使用password_hash生成带随机盐的哈希并用password_verify校验。第三在Logged-in.php、pass_change.php、failed.php和index.php的header跳转后立即添加exit，修正Auth Cookie仅做布尔标记的缺陷，改用服务端高熵随机会话令牌并在登录成功后调用session_regenerate_id防止会话固定。最后在Logged-in.php第26行使用htmlspecialchars输出用户名，将current_password改为type=password，去掉login_create.php第49行的mysql_error回显，并统一跳转文件大小写为Logged-in.php以兼容Linux部署。

6、修复后回归验证。回归验证应在测试库中完成四类用例核查：一是常规注册、登录、修改密码与注销全流程可用，旧密码失效且新密码生效；二是注册含特殊符号测试名后再登录改密，确认预处理语句保持字面量匹配，影响行数严格为1且不会误改其他账号；三是未登录状态下直接请求Logged-in.php和pass_change.php，确认返回302且响应体不包含受保护表单或执行任何UPDATE逻辑；四是检查Logged-in.php页面源码中用户名是否已做HTML实体转义，并确认错误响应不包含MySQL报错细节。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误把已入库或会话中的数据当成绝对可信输入。

- 现象：审计pass_change.php时只检查三个POST密码字段都调用了转义函数，便误判该接口不存在SQL注入。
- 原因：开发者默认经过注册转义后存进MySQL并经登录放入Session的值是安全的，忽略了入库后转义符已被数据库解释还原。
- 解决：坚持在每一次SQL构造点执行参数化绑定，把数据库、会话和缓存读取出的字段统一视为需要绑定参数的数据值。

2、忽略重定向header之后缺少exit的执行穿透。

- 现象：未认证请求访问pass_change.php或Logged-in.php时虽收到302响应头，但响应体仍包含后续HTML或触发数据库操作。
- 原因：PHP的header函数只追加响应头，并不会自动中止当前脚本执行，第11行和第13行后均缺少exit或die。
- 解决：在所有鉴权失败跳转语句后紧跟exit，并在受保护页面顶部封装统一的鉴权守卫函数。

3、Windows与Linux文件名大小写差异导致移植故障。

- 现象：在本地Windows phpStudy下登录跳转正常，迁移到Linux环境后访问logged-in.php出现404错误。
- 原因：index.php第4行和login.php第45行引用小写logged-in.php，而磁盘真实文件名为Logged-in.php。
- 解决：统一代码引用与真实文件名的大小写，并在上线前用区分大小写的容器环境完成路由回归。

4、忽视查重与插入两处引号和转义函数不一致。

- 现象：login_create.php第30行查重能正常拦截重复名，但后续第48行插入在遇到异常输入时直接打印MySQL报错。
- 原因：代码使用已废弃的mysql_escape_string且查重用单引号、插入用双引号，第49行还把mysql_error()直接输出到页面。
- 解决：统一改用PDO预处理语句并在数据库层对username列添加UNIQUE约束，对客户端只返回通用提示信息。

## 六、问题与解答

**问：为什么注册时调用了转义函数却依然会形成二次注入风险？**

答：转义函数仅在当前SQL语句解析期间防止字面量提前闭合，MySQL执行INSERT时会去掉用于转义的反斜杠并将原始字符存入表字段。当登录流程把数据库里的原始用户名读取到Session，改密接口pass_change.php第38行又在不做参数化的前提下直接拼接进UPDATE语句时，原本被安全存储的字符便在第二次SQL解析中重新获得语法语义，因此仅靠入口转义无法根除跨请求注入。

**问：login_create.php使用mysql_escape_string有什么额外缺陷？**

答：mysql_escape_string是PHP早期废弃函数，不接收数据库连接句柄也不感知当前MySQL会话字符集，在非默认编码场景下容易产生逃逸误差。同时该文件第30行查重使用单引号而第48行INSERT使用双引号，且未在数据库表上确认唯一索引，存在竞态与语法差异。工程上应彻底放弃这类字符串转义函数，统一迁移至PDO或mysqli预处理机制。

**问：为什么Logged-in.php第26行也需要同时纳入安全修复范围？**

答：Logged-in.php第26行直接执行echo输出$_SESSION["username"]，没有使用htmlspecialchars等上下文编码函数。一旦注册阶段允许用户名包含HTML或脚本标签字符，即便后端SQL已完全改为参数化，恶意标记仍会在用户每次登录后在浏览器中被解释执行，形成存储型XSS。因此二次数据读取不仅要在SQL层绑定参数，还要在HTML层做输出编码。

**问：pass_change.php用影响行数等于1校验是否足够安全？**

答：mysql_affected_rows仅返回上一次UPDATE实际变更的行数，无法阻止前置WHERE条件被篡改，也无法区分新旧密码相同时返回0行的正常边界情况。此外如果查询命中多行并意外修改多个账号，事后判断影响行数不等于1并不能自动回滚已提交的更新。正确做法是用预处理语句绑定会话用户ID和主键，并在必要时结合事务与显式旧密码哈希校验。

## 七、总结

- 二次注入的本质是跨请求信任边界断裂，数据在首次入库时已完成转义还原，每次重新进入SQL解析都必须重新绑定参数。
- 多文件业务审计要完整串联注册、登录、会话存储、展示和修改五个环节，不能只盯着单个页面的表单输入。
- header重定向后必须紧跟exit，且不能用客户端可读写的简单Cookie标记（如Auth=1）替代服务端会话鉴权。
- 账号模块应同步修复密码明文存储、未转义HTML输出、废弃mysql扩展与错误详情回显四类伴生隐患。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP认证安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
