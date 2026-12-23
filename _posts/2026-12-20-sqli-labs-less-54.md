---
layout: post
title: SQLi-Labs第54关单引号结果回显挑战Writeup
date: "2026-12-20 14:00:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, challenge, single-quote, attempt-limit, error-suppressed, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第54关单引号结果回显挑战（目录：`Less-54/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-54`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools网络面板，VS Code源码审计，本地phpStudy与MySQL日志

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第54关
- 请求方式与参数：GET（查询参数）与POST（重置与答案提交表单），核心参数为GET参数id，POST参数reset，key与answer_key，以及Cookie参数challenge
- 核心关注点：security.users单引号字符串拼接查询与challenges动态库元数据核验逻辑
- 考点：Challenge系列初始化机制，单引号字符串边界，10次尝试上限与越界后仍执行查询的时序缺陷，结果直接回显与错误屏蔽对照，双层转义误用

## 三、解题思路

第54关是SQLi-Labs的Challenge-1起始关卡，与前53关固定表结构练习不同，本组12关共享同一套动态建库框架：sql-connections/setup-db-challenge.php在每次重置时销毁并重建challenges数据库，生成10位大写字母数字随机表名，以secret_加4位随机字符作为密钥列名，并写入24位随机密钥与低熵MD5会话哈希。本关作为系列开篇，设置$times=10的较紧请求上限，旨在训练审计人员在有限探测预算下结合页面反馈特征快速识别数据边界，而非依赖无限制盲试。

源码第97行将未经验证的GET参数id直接拼入单引号字符串字面量，即security.users表的id等值查询模板并附加LIMIT 0与1。成功命中行时，第104行与第106行直接把数据库返回的username与password字段渲染到HTML中，构成高带宽结果回显渠道。失败分支第112行的mysql_error调用已被注释，说明本关关闭了显式数据库报错回显。相比之下，第55关至第57关将上限放宽至14次并更换为括号或双引号闭合，第58关至第61关把上限压至5次但打开报错回显并切换为静态数组输出，第62关至第65关则屏蔽报错并把上限扩大至130次。

审计应先分离两条业务通道：一条是携带GET参数id且受tryy计数约束的用户查询路径，另一条是携带POST参数answer_key且不计入tryy次数的密钥核验路径。在白盒审查阶段，先定位sql-connect-1.php如何选定challenges库，再确认查询语句显式跨库引用security.users，最后逐行核对next_tryy自增计数，view_attempts读数与超限跳转header之间的执行顺序。受控诊断阶段应将正常数值基线与语法异常输入做单变量对照，在严格控制请求次数的前提下验证闭合形态，错误抑制策略以及超限未终止脚本的逻辑漏洞。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-54/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-54/index.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8
Accept-Language: zh-CN,zh;q=0.9,en;q=0.8
Cookie: challenge=<32位随机MD5会话值>
Connection: close

HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8
Set-Cookie: challenge=<首次访问下发，30天有效，无HttpOnly>

You have made : 1 of 10 attempts
Your Login name:Dumb
Your Password:Dumb
```

首次不带challenge Cookie访问时，服务端会通过data函数读取动态表第1行的sessid字段并通过Set-Cookie下发，但未设置HttpOnly，Secure与SameSite属性，且后续请求中$sessid变量读取后从未参与SQL过滤或鉴权。带GET参数id=1请求时，页面顶部输出当前已消耗1 of 10 attempts，紧接着返回数据库字段username与password原值。此外，本关与第55关至第57关在冒号前后没有空格，区别于第58关至第65关带空格的静态数组模板。

2、输入源与前置逻辑定位。从入口第22行至第30行可见，脚本加载sql-connect-1.php与functions.php，关闭PHP错误输出error_reporting(0)，并调用table_name及两次column_name从information_schema动态取得随机表名，会话列名与密钥列名。第34行以未提交answer_key为前提进入主流程；第37行处理POST参数reset时仅将challenge Cookie设为过期并发送refresh为4秒的跳转头到setup-db-challenge.php，且直接把未校验的$_SERVER[PHP_SELF]拼入url参数。第65行取得GET参数id后，第70行至第72行无锁追加写入同目录result.txt，随后第76行调用next_tryy执行自增更新，第79行回显尝试次数。

3、核心汇聚点白盒审计。核心漏洞汇聚点位于第97行：SQL模板以单引号包裹用户输入id并直接传入废弃的mysql_query函数，没有任何参数绑定，类型转换或白名单校验。同一文件的多处次级风险同样值得记录：第一，第85行至第92行判断$tryyy大于等于$times加1时发出refresh为3秒的重置跳转头，却漏掉exit或die，导致当前超限请求依然会执行第97行查询；第二，第148行至第152行的answer_key验证分支先后调用addslashes与mysql_real_escape_string造成双重转义，且失败时or die直接输出mysql_error与拼写错误的提示submittion；第三，setup-db-challenge.php建表时使用GBK字符集，第33行创建库语句后仍在跳转前向响应体打印了随机表名与随机列名，形成初始化阶段信息泄露。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[诊断记录一：正常整型边界]
输入类别：合法正整数（id=1）
计数器变化：tryy由0递增至1，提示1 of 10 attempts
响应特征：HTTP 200，正常输出Login name与Password两行数据库原值

[诊断记录二：不存在记录边界]
输入类别：超出主键范围的整数（id=999）
计数器变化：tryy递增至2，提示2 of 10 attempts
响应特征：HTTP 200，无记录行渲染，亦无MySQL报错文本

[诊断记录三：单引号字面量干扰对照]
输入类别：包含单个单引号边界字符的受控测试值
计数器变化：tryy递增至3，提示3 of 10 attempts
响应特征：HTTP 200，页面结果区域为空，证明错误输出被第112行注释屏蔽
源码印证：第97行单引号直接闭合用户输入，语法失败时mysql_fetch_array返回false

[诊断记录四：超限控制流审计对照]
输入类别：计数器到达11次阈值后的单次合法查询
计数器变化：tryy达到11，触发$tryyy大于等于11分支
响应特征：响应头出现Refresh 3秒重置指令，但同一响应体仍渲染第97行查询结果
风险结论：缺乏exit终止语句使重置延迟窗口可被利用，单凭refresh头不能形成安全屏障

[诊断记录五：答案提交分支独立性核查]
输入类别：POST提交随机占位字符串（不含真实secret key）
计数器变化：tryy保持不变，说明answer_key分支绕过了尝试次数统计
响应特征：渲染slap1.jpg并在3秒后跳转回index.php，无CSRF令牌校验

[日志副作用核查]
本地文件：Less-54目录下result.txt被逐行追加原始ID值，存在换行符日志污染风险
横向对比：本关为10次上限与单引号直接回显，不同于Less-55的14次括号数字型及Less-58的5次报错回显
```

5、工程级修复与安全加固。首要修复是用PDO或mysqli预处理语句彻底重构第97行用户查询与第152行密钥核验查询，将id强制约束为正整数后以绑定参数传入，同时移除已废弃的mysql扩展与addslashes加mysql_real_escape_string的双重转义逻辑。其次应在第85行超限分支及所有redirect逻辑后立刻执行exit终止脚本，并将计数检查改为查询前原子事务判定，避免先执行SQL再提示重置。第三，统一challenges库字符集为utf8mb4，在setup-db-challenge.php中使用random_bytes或random_int替代rand生成随机标识与会话令牌，删除响应体中泄露随机表名与列名的调试回显，并对redirect目标做白名单校验以消除开放重定向。第四，为challenge Cookie补充HttpOnly，Secure与SameSite属性，为reset与answer_key表单增加CSRF令牌与速率限制，关闭result.txt明文请求日志或转移至Web根目录外并做换行转义与文件锁控制。

6、修复后回归验证。修复部署后需按以下检查项逐一复测：首先以正常整数id=1验证业务功能仍返回预期记录，再以负数，小数，超长字符串及含引号边界字符验证应用统一返回参数无效提示且数据库通用查询日志中参数始终处于预处理占位位置；其次在尝试次数到达上限时确认HTTP响应体不再包含任何查询数据，仅返回受控重置提示，且服务端已严格中断后续DB访问；再次向answer_key提交任意含特殊字符与反斜杠的占位值，确认无SQL报错，无拼写错误异常泄露，且触发独立限流策略；最后核查响应头Cookie属性，CSRF校验拦截，reset跳转目标白名单拦截以及Web目录内不再新增可下载的result.txt明文日志。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、忽略result.txt无条件记录引发日志污染与信息泄露。

- 现象：审计人员仅关注页面HTML回显与MySQL查询语句，忽略了同级目录下不断膨胀的result.txt文件。
- 原因：源码第70行至第72行在执行任何校验之前就以追加模式写入原始GET参数id，既无文件锁也无CRLF转义，若Web服务器允许直接访问该文本文件还会暴露所有历史探测输入。
- 解决：在白盒审查中同步检查文件写入接口，生产环境禁止将请求参数直接落盘到Web可访问目录，确需审计日志时改用集中式结构化日志组件并剥离控制字符。

2、误以为达到10次上限后服务端立刻阻断了第11次查询。

- 现象：观察到第11次请求出现超限重置提示后，误判该次请求的SQL查询未真正到达数据库。
- 原因：源码第85行使用$times加1即11作为阈值且只发送refresh为3秒的HTTP头，没有调用exit或return终止当前PHP进程，因此第97行查询依然会完整执行并返回结果。
- 解决：所有认证，限流或重置跳转逻辑在输出响应头后必须显式调用exit终止后续代码流，并将配额校验设为前置原子操作而非查询前宽松提醒。

3、将双重转义误认为可靠的密钥提交防线。

- 现象：看到answer_key分支同时调用了addslashes与mysql_real_escape_string，便认为提交校验逻辑安全完备。
- 原因：双重转义会破坏正常输入中的反斜杠与引号语义，属于错误叠加的字符串拼接补丁，而且在GBK等历史字符集配置下字符串转义仍依赖正确的连接字符集同步，无法替代参数化绑定。
- 解决：彻底移除addslashes与手工拼接，统一采用PDO预处理并显式设置charset=utf8mb4，同时为密钥核验接口补充CSRF令牌与独立失败频控。

4、忽略setup-db-challenge.php在跳转前的元数据回显。

- 现象：在评估动态随机表名与随机列名防护强度时，误判外部观测者完全无法获知表结构变化。
- 原因：setup-db-challenge.php第52行与第69行通过echo输出新建表名与密钥列名，随后才发出refresh为0秒的跳转头，任何保留响应体的代理抓包工具都能直接读取这些调试信息。
- 解决：删除所有面向客户端的建库与结构调试输出，将初始化操作改为仅限CLI或内网管理口调用，重定向时使用严格302状态码并立即exit。

## 六、问题与解答

**问：第54关为什么比第55关至第57关少了4次尝试上限？**

答：第54关使用最基础的单引号字符串闭合形态，没有额外的括号嵌套，且数据库查询命中后会直接把username与password原值输出到页面，因此审计与验证所需的基础探测轮次较少。源码中作者将Challenge-1的$times设为10作为入门阈值，随后在第55关至第57关因引入括号与双引号变体而将$times微调至14，但无论10次还是14次都无法替代参数化查询防御。

**问：页面不显示MySQL报错时为什么仍能判断闭合形态？**

答：虽然第112行注释了mysql_error输出导致看不到显式语法错误文本，但页面仍保留了正常记录回显与空白响应之间的布尔差异。通过固定id=1基线并对照不存在主键与含引号边界字符在DOM节点和响应长度上的变化，再结合白盒审计源码第97行的模板结构，即可明确判断输入处于单引号字符串字面量上下文中。

**问：functions.php中的column_name函数存在什么隐藏缺陷？**

答：源码functions.php第48行查询information_schema.columns时仅约束了table_name条件，遗漏了table_schema等于$dbname1的限制。如果同一MySQL实例的其他数据库中恰好存在同名表，返回值可能发生跨库列偏移。此外，table_name，column_name与data等函数每次调用都会重新include数据库连接文件，造成不必要的重复建连开销。

**问：为什么说challenge Cookie没有起到真正的会话绑定作用？**

答：第49行至第60行在缺少challenge Cookie时会从动态表读取sessid并下发30天有效期的Cookie，但存在Cookie时代码仅仅执行$sessid=$_COOKIE[challenge]赋值操作，后续SQL查询与tryy计数器从未校验该Cookie与服务端记录是否一致。更重要的是，Cookie未配置HttpOnly，Secure与SameSite标志，且会话哈希来自md5(rand(0与100000))，熵值空间极小。

**问：为什么不能仅依靠随机表名与随机列名防范SQL注入？**

答：随机表名与随机列名属于隐匿式安全做法，并没有修复第97行字符串拼接这个根因漏洞。在存在SQL注入点时，数据库元数据表information_schema依然可能被同一查询会话读取，且一旦初始化脚本或报错页泄露了表名，随机化防护即告失效。工程上必须通过预处理语句与最小数据库账户权限从根本上消除注入面，并禁止业务账号随意跨库访问。

## 七、总结

- 第54关以$times=10的单引号直接回显形态拉开Challenge系列序幕，关闭了显式MySQL报错但保留了高带宽字段输出。
- 重置机制依赖refresh跳转头且缺乏exit终止语句，超限请求当次依然会执行SQL查询，属于典型的控制流时序缺陷。
- 随机表名，随机列名与低熵MD5 Cookie属于表层混淆，无法弥补字符串拼接与缺乏参数化的根本漏洞。
- 防御加固须同步覆盖预处理重构，跨库最小权限，Cookie安全标志，CSRF防护，独立提交限流以及Web目录日志清理。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
