---
layout: post
title: SQLi-Labs第45关POST登录括号盲注堆叠与会话链路审计Writeup
date: "2026-12-17 14:00:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, stacked-query, mysqli-multi-query, post, auth, blind, parenthesis, session, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第45关POST登录括号盲注堆叠与会话链路审计（目录：`Less-45/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-45`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第45关
- 请求方式与参数：POST（表单提交至login.php处理），核心参数为表单字段login_user与login_password（提交按钮mysubmit）
- 核心关注点：login.php未处理login_password即拼接单引号圆括号SQL并调用mysqli_multi_query，且关联会话改密链缺陷叠加
- 考点：括号型盲注堆叠、不对称转义、Auth Cookie会话伪造、缺失exit与二次注入改密链

## 三、解题思路

第45关是SQLi-Labs堆叠查询系列的收官关卡，页面标题标注为Stacked Query Blind based twist。它把前几关的全部难点叠加成了一个综合体：POST登录入口、仅转义用户名不转义密码的不对称处理、单引号加圆括号的复合SQL边界、隐藏全部报错信息的盲注静默表现，以及支持分号多语句的mysqli_multi_query接口。与此同时，登录后的logged-in.php与pass_change.php构成了一条完整的会话管理与修改密码业务链，为我们全面复盘认证与会话安全规范提供了极佳的收尾样本。

打开Less-45/login.php查看sqllogin函数，其结构与Less-44几乎完全一致，唯一的核心差异在于第42行把单引号拼接改成了单引号加圆括号包裹的复合形式，与Less-43保持对应。第25行对login_user调用mysqli_real_escape_string，第26行对login_password原样拼接，第43行通过@mysqli_multi_query执行，并彻底删除了所有mysqli_error报错输出。一旦突破认证或利用会话缺陷进入logged-in.php与pass_change.php，就会立刻遭遇缺少exit的重定向控制、恒为1的可伪造Auth Cookie、未转义输出的SESSION用户名以及直接拼接SESSION变量更新密码的二次注入风险。

作为堆叠查询系列的综合审计收官，本关应当把“输入边界—多语句引擎—会话维持—改密闭环”四层串联起来评估。第一步确认Less-45/index.php与login.php中圆括号边界、不对称转义及盲注静默特性；第二步横向对照Less-42到Less-45的四象限矩阵，理清报错与盲注、无括号与有括号的完整演进关系；第三步重点精读logged-in.php与pass_change.php的会话控制逻辑（Cookie Auth=1、header后缺exit、登出未销毁客户端Cookie属性与缺乏CSRF令牌）；第四步给出面向现代Web应用的认证加会话一体化加固蓝图。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-45/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /sqli-labs/Less-45/login.php HTTP/1.1
Host: 192.168.216.129
Content-Type: application/x-www-form-urlencoded
Content-Length: 48
Accept: text/html,application/xhtml+xml
Accept-Language: zh-CN,zh;q=0.9
Connection: close

login_user=Dumb&login_password=Dumb&mysubmit=Login
```

通过Burp捕获登录表单请求，实际POST目标为Less-45/login.php。携带合法凭据提交时返回302跳转至logged-in.php，同时下发PHPSESSID与固定值Auth=1两个Cookie，其中logged-in.php在页面醒目位置直接打印SESSION用户名并提供修改密码与Logout表单。提交错误口令或异常字符时，页面统一渲染slap1.jpg图片而不回显任何数据库错误细节。未登录状态下直接访问logged-in.php或pass_change.php虽然会触发header Location跳转，但服务端脚本并未在跳转后调用exit。

2、输入源与前置逻辑定位。Less-45/index.php第2行到第5行检查SESSION与Auth Cookie并在缺少exit的情况下跳转logged-in.php，第20行把表单提交至login.php。Less-45/login.php在HTML输出后才启动session_start，第23行创建mysqli连接未设定字符集，第25行仅转义login_user，第26行原样接收login_password。后续的logged-in.php第3行到第10行与pass_change.php第7行到第14行使用了相同的嵌套if检查逻辑，只要未携带Auth Cookie便连续调用两次header重定向却始终缺少exit终止执行。

3、核心汇聚点白盒审计。本关汇聚了全系列最完整的安全缺陷组合。登录口（login.php第42行到第43行）采用单引号圆括号拼接未转义的login_password并交给@mysqli_multi_query执行，无任何报错输出也无私有日志；会话层（login.php第71行到第72行）未执行session_regenerate_id防范会话固定，且额外下发固定值Auth=1 Cookie（注释写15分钟实际60分钟，无HttpOnly、Secure与SameSite）；改密层（pass_change.php第31行到第39行）混用旧版mysql扩展，直接拼接来自SESSION的username执行UPDATE，且未包含CSRF令牌校验、新旧口令强度策略及密码哈希存储；展示层（logged-in.php第26行）直接输出未HTML编码的SESSION用户名。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：基线POST登录与会话建立
观测结果：提交合法凭据至login.php，成功跳转logged-in.php并下发PHPSESSID与Auth=1
审计判断：确认登录认证与改密表单共同依赖SESSION与Auth Cookie双重状态维持

对照项2：Less-42至Less-45四象限矩阵对比
观测结果：Less-42无括号报错、Less-43括号报错、Less-44无括号盲注、Less-45括号盲注
审计判断：四关共享同一套不对称转义与multi_query内核，仅变化括号层数与error回显开关

对照项3：密码字段边界与静默响应核查（不执行破坏性操作）
观测结果：login_password含引号时无任何报错回显，仅显示slap1.jpg，无法靠报错发现异常
审计判断：静默页面下必须依靠白盒代码审阅识别圆括号拼接与多语句接口风险

对照项4：会话鉴权缺少exit与CSRF令牌审计
观测结果：logged-in.php与pass_change.php在header重定向后均无exit，表单无随机CSRF token
审计判断：未登录请求可能继续触发后续逻辑，且已登录用户面临跨站伪造改密风险

对照项5：改密页二次注入与明文口令审查
观测结果：pass_change.php直接拼接SESSION username并执行明文UPDATE，且无口令复杂度校验
审计判断：若历史注册或登录阶段污染了SESSION，改密语句将直接转化为二次SQL注入
```

5、工程级修复与安全加固。面向Less-45的一体化修复蓝图包含四个核心支柱。第一支柱是数据访问层重构：在login.php与pass_change.php中全面停用mysqli_multi_query与旧版mysql扩展，统一使用PDO或mysqli单语句原生预编译绑定，并在连接建立时明确指定utf8mb4字符集；所有密码存储与核验升级为password_hash与password_verify。第二支柱是会话管理加固：所有session_start与重定向逻辑移至HTML输出之前并在每次header后强制紧跟exit；登录成功即调用session_regenerate_id防止会话固定；废弃固定值Auth=1 Cookie，为会话Cookie开启HttpOnly、Secure与SameSite属性，登出时彻底清空SESSION数组、过期客户端Cookie并调用session_destroy。第三支柱是业务安全增强：在改密表单加入绑定会话的随机CSRF令牌，强化新密码复杂度校验并在改密成功后失效旧会话。第四支柱是输出与可观测性：logged-in.php对用户名做htmlspecialchars编码，所有异常对外返回统一模糊提示，对内写入受保护日志并启用登录限速。

6、修复后回归验证。完整验收需覆盖登录、会话、改密与登出全生命周期。第一，验证合法登录生成全新会话ID且Cookie具备HttpOnly与SameSite标志，不再出现Auth=1。第二，在login_user与login_password分别提交含引号、括号、反斜杠与分号的边界样本，确认返回统一失败提示且无数据库语法报错或额外语句执行。第三，未授权直接POST请求pass_change.php必须立即重定向并终止执行；携带已登录会话但缺失或伪造CSRF令牌提交改密请求必须被403拒绝；合法改密后旧口令立刻失效且旧会话被吊销或轮换。第四，验证包含HTML特征字符的用户名在logged-in.php被安全转义，登出后回退浏览器无法重用原会话访问受保护页面。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为给登录页加了圆括号又隐藏报错就足够安全。

- 现象：Less-45既增加了括号边界又抹掉了所有mysqli_error回显，表面上极难通过简单测试发现异常。
- 原因：这些措施均属于增加表层分析成本的隐蔽手段，并未触及login_password未预处理与mysqli_multi_query两个根因。
- 解决：坚持安全源于设计而非隐蔽，用单语句预处理查询、类型校验与password_verify替代一切表层掩盖。

2、在鉴权失败跳转中缺少exit导致逻辑穿透。

- 现象：pass_change.php顶部判断未登录时调用了两次header Location，却未执行exit终止脚本。
- 原因：即使客户端收到302响应头，服务端PHP引擎依然会继续向下解析并执行POST提交的UPDATE改密代码。
- 解决：在所有鉴权中间件及重定向语句后强制调用exit或die，并用自动化测试核验未授权POST的副作用。

3、忽视登出流程与改密流程中的会话固定和CSRF风险。

- 现象：login.php登录成功未刷新session id，pass_change.php既无CSRF令牌也不在登出时清理会话数组。
- 原因：开发注意力全集中在SQL查询本身，忽略了围绕会话生命周期的其他OWASP核心防护要求。
- 解决：登录时调用session_regenerate_id、敏感操作绑定随机CSRF令牌、改密与登出时彻底销毁旧会话。

4、认为从SESSION读取的值天然可信而直接拼接SQL。

- 现象：pass_change.php直接把$_SESSION中的username拼入UPDATE语句，未做预处理绑定。
- 原因：SESSION数据可能源于此前受污染的数据库查询结果或注册输入，直接拼接即构成典型的二次SQL注入链路。
- 解决：对所有进入SQL的数据（包括来自数据库、SESSION或配置文件的内部变量）一视同仁地执行预处理绑定。

## 六、问题与解答

**问：如何用一个简洁的矩阵把Less-42到Less-45四关的差异彻底记牢？**

答：这四关实际上是POST登录场景下完全对称的二乘二组合：它们共享同一个隐患内核（仅转义login_user、未转义login_password、调用mysqli_multi_query、硬编码Auth=1 Cookie且配套相同的pass_change.php）。差异只在两个维度：按有无报错分，Less-42与Less-43直接打印mysqli_error，Less-44与Less-45删除报错属于盲注静默；按SQL边界分，Less-42与Less-44采用单引号包裹，Less-43与Less-45采用单引号加圆括号包裹。

**问：在pass_change.php中未授权请求缺少exit到底会产生什么严重后果？**

答：在PHP执行模型里，header函数的作用仅仅是在HTTP响应头中写入一条Location重定向指令，它绝对不会像return或exit那样立刻停止当前脚本继续执行。如果外部请求在未携带有效会话Cookie的情况下直接向pass_change.php发起带有submit与密码参数的POST请求，脚本虽然发出了302跳转头，但依然会继续向下运行第26行以后的密码修改数据库操作。因此任何鉴权跳转后漏写exit都是非常危险的逻辑穿透缺陷。

**问：为何SESSION取出的username也必须走预处理绑定？**

答：很多开发者存在一个常见误区，认为只有直接来自GET或POST的数据才危险，存进数据库或SESSION里的数据就已经是受信任的内生数据了。实际上在复杂应用中，用户名可能最初来自未经严格清洗的注册接口、历史导入数据或某处存在注入的登录查询结果。一旦带着特殊引号字符进入SESSION并在pass_change.php被直接拼入UPDATE语句，就会立即触发高危的二次SQL注入。因此预处理绑定应当覆盖全部进入SQL的变量。

**问：按照OWASP会话管理指南本关的登录与登出流程缺少了哪些必备属性？**

答：对照OWASP会话管理最佳实践，本关至少缺失五项核心控制：第一是登录成功后未调用session_regenerate_id更换全新会话ID以防御会话固定；第二是额外下发固定常量Auth=1 Cookie，且未给会话Cookie配置HttpOnly、Secure与SameSite安全属性；第三是修改密码等敏感表单未校验随机CSRF令牌；第四是改密成功后未主动轮换或吊销其他旧会话；第五是登出代码只调用了session_destroy而未同步清空SESSION超全局数组和过期客户端PHPSESSID Cookie。

**问：完成SQLi-Labs第34到45关审计后可以提炼出哪几条跨关卡通用防线？**

答：回顾本阶段全部十二关可以看到，无论是第34到37关的宽字节与转义失效，还是第38到45关的mysqli_multi_query堆叠查询与盲注静默，最终都能收敛到四条跨语言通用的工程防线：一是彻底放弃字符串拼接和单字节手工转义，全面启用原生服务端预编译参数绑定；二是全链路通过驱动原生API统一使用utf8mb4编码；三是对数值与枚举参数叠加严格白名单类型校验并落实数据库账号最小权限；四是完善统一脱敏报错、私有安全日志与现代会话认证规范。

## 七、总结

- Less-42到Less-45构成括号与报错二乘二矩阵，本质同源均为password未预处理叠加multi_query。
- 鉴权跳转后漏写exit、可伪造Auth=1 Cookie、缺CSRF令牌与二次注入改密构成了高危会话链路。
- 切勿信任SESSION或数据库读出的内生字符串，全部进入SQL的变量都必须统一使用预处理绑定。
- 完成宽字节与堆叠专题的终极结论是：预编译、utf8mb4、强类型校验、最小权限与现代会话规范缺一不可。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP会话管理指南](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
