---
layout: post
title: Pikachu水平越权Writeup
date: "2026-12-15 10:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, overpermission, idor, web]
---

## 一、学习环境

- 靶机：Pikachu水平越权（路由：`vul/overpermission/op1/op1_mem.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，水平越权
- 请求方式与参数：GET，核心参数为username、submit（另有logout用于退出会话）
- 核心关注点：member表按传入username查询并回显个人资料，缺少会话归属校验
- 考点：BOLA与IDOR、Authentication与Authorization解耦、会话绑定校验、重定向缺exit与输出转义

## 三、解题思路

本关模拟已登录会员的个人资料查询中心，入口位于op1_login.php，页面提示使用测试账号登录后跳转至op1_mem.php。会员中心界面提供隐藏字段username以及点击查看个人信息按钮，表单以GET方式将当前用户名提交给op1_mem.php自身进行处理。服务端依据查询结果渲染姓名、性别、手机、住址和邮箱等个人隐私字段，属于典型的基于用户标识读取单条资源的业务场景。若服务端误将前端隐藏表单视为不可篡改的可信边界，同级别不同账号之间就会面临个人资料横向越界读取的风险。

水平越权在OWASP API安全体系中常归类为对象级授权失效（BOLA）或直接对象引用不安全（IDOR），本质在于Authentication（身份认证）与Authorization（权限授权）未正确解耦与衔接。系统通过check_op_login函数验证来访者持有有效会话，仅回答了你是谁，却没有在查询目标资源时核验你是否有权读取该对象。此外，op1_mem.php将来自GET请求的用户标识直接代入SQL查询而未与服务端Session中的身份强绑定，且未登录跳转分支缺少exit终止执行，仍可能向HTTP响应体输出后续内容。更进一步，回显个人资料字段时未调用htmlspecialchars进行HTML实体编码，若数据入库前缺乏过滤，还会叠加存储型XSS隐患。

解题遵循黑盒抓包、白盒审计、边界对照与修复回归四步链路。先在Burp Suite Proxy与DevTools网络面板中记录正常登录与点击查看个人信息生成的GET报文，确认隐藏域username通过查询字符串传递且携带PHPSESSID会话Cookie。随后对照op1_login.php、op1_mem.php与inc/function.php追踪Session写入、登录态检查及数据库查询拼接点，定位认证与对象归属校验的断层。最后通过受控的双账号对照验证归属隔离缺口，并以会话派生身份与参数化查询为核心制定修复方案后再执行回归验证。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/overpermission/op1/op1_mem.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/overpermission/op1/op1_mem.php?username=demo_user_a&submit=%E7%82%B9%E5%87%BB%E6%9F%A5%E7%9C%8B%E4%B8%AA%E4%BA%BA%E4%BF%A1%E6%81%AF HTTP/1.1
Host: 127.0.0.1
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Cookie: PHPSESSID=example_session_token_a
Referer: http://127.0.0.1/vul/overpermission/op1/op1_mem.php
Connection: close
X-Audit-Note: baseline-self-query
```

正常登录后在浏览器点击按钮，DevTools显示浏览器向op1_mem.php发起HTTP200响应的GET请求，URL查询串明文携带username与submit两个参数。响应HTML中的div#per_info区域准确渲染当前会话账号的姓名、性别、手机、住址和邮箱等资料条目。若在未携带有效PHPSESSID时直接请求该页面，响应状态码为302并附带Location头指向op1_login.php，但因源码缺少exit，抓包仍可见完整页面HTML骨架随跳转响应一同返回。

2、输入源与前置逻辑定位。登录阶段op1_login.php通过POST接收username与password，经escape转义后查询member表验证MD5口令，成功后写入$_SESSION[op][username]与$_SESSION[op][password]（值为sha1(md5(口令))）。进入op1_mem.php后，前置逻辑调用inc/function.php中的check_op_login($link)核对Session凭据是否存在于member表且仅返回一条记录。需要留意的是，check_op_login函数内部直接将$_SESSION[op][username]拼接进SQL语句而未重新转义，而主业务逻辑随后直接读取$_GET[username]和$_GET[submit]作为查询触发条件。隐藏表单虽然将$_SESSION[op][username]渲染进input value，但进入HTTP传输层后该字段完全处于客户端可控范围。

3、核心汇聚点白盒审计。核心汇聚点位于op1_mem.php的条件分支中：在判断isset($_GET[submit])且$_GET[username]非空后，代码对$_GET[username]调用escape转义并拼接SQL语句select * from member where username=变量。源码中未对传入的username与$_SESSION[op][username]做任何相等性校验，也没有在WHERE子句中直接采用Session内保存的当前用户身份，导致任意有效登录态都能查询他人记录。同时，mysqli_num_rows($result)==1命中后直接把username、sex、phonenum、address和email拼入HEREDOC模板输出，缺少htmlspecialchars上下文转义。另外，未登录分支header(location:op1_login.php)之后未调用exit，退出登录分支同样缺少exit，属于典型的控制流终止缺陷。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：本表仅记录双虚构测试账号下的受控审计对照与修复判定指标。
============================================================
对照项1：基线自查请求（会话属于账号A，参数为账号A）
请求条件：Cookie对应demo_user_a，查询参数username=demo_user_a
响应观测指标：HTTP状态码200，div#per_info仅回显demo_user_a字段
安全判定结论：符合最小必要原则，属于预期正常业务行为
------------------------------------------------------------
对照项2：跨账号标识对照（会话属于账号A，参数改为同级账号B）
请求条件：Cookie对应demo_user_a，查询参数username=demo_user_b
修复前观测指标：HTTP状态码200，服务端仍返回demo_user_b个人资料
修复后观测指标：HTTP状态码403或仅回显当前会话demo_user_a资料
安全判定结论：修复前存在BOLA横向越权，修复后对象隔离生效
------------------------------------------------------------
对照项3：空参数与未登录直连对照
请求条件：移除Cookie或将username置空后发起请求
修复前观测指标：未登录返回302但响应体残留页面HTML骨架
修复后观测指标：未登录返回302且响应体为空并立即终止脚本
安全判定结论：确认鉴权跳转后必须显式调用exit终止执行
------------------------------------------------------------
对照项4：审计记录核查指标
检查字段：操作人会话标识、目标对象标识、请求时间戳、判定结果
预期结论：越权拒绝事件完整写入安全日志且不包含明文敏感字段
```

5、工程级修复与安全加固。代码层最彻底的修复是彻底取消前端传入的username身份参数，直接从服务端$_SESSION[op][username]或不可篡改的用户主键读取个人资料，或者在确需传参的多资源接口中强制校验目标所有者ID等于当前会话ID并遵循Default-Deny原则。所有数据库查询改用mysqli或PDO预处理参数化绑定，包括check_op_login内部对Session值的二次校验，杜绝二次注入风险，并在每次header跳转后立即补充exit。输出层对所有来自数据库的资料字段统一调用htmlspecialchars按ENT_QUOTES与UTF-8选项进行实体编码，退出登录与凭据更新时重新生成会话ID以防会话固定。运行时配置应为Session Cookie开启HttpOnly、Secure与SameSite属性，并在生产网关层结合访问审计日志监控短时间高频枚举不同用户标识的异常行为。

6、修复后回归验证。修复上线后先用虚构账号A正常登录并点击查看个人信息，确认HTTP200且页面正常展示账号A自身资料且无格式异常。随后在Burp Repeater中保持账号A的Cookie不变，分别尝试篡改username参数为账号B、空字符串及无Cookie直连请求，预期分别返回403或仅展示账号A资料、忽略非法请求以及返回无响应体的302跳转。最后核对服务端安全日志与PHP错误日志，确认无SQL语法异常、无敏感资料泄漏且越权拦截事件字段齐全。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误把前端隐藏字段当作安全边界。

- 现象：在浏览器界面中看不到用户名输入框，误以为普通用户无法改动查询对象，抓包后才发现表单携带了hidden类型字段username并被GET明文上传。
- 原因：HTML表单中的type=hidden仅影响浏览器视觉渲染，不影响HTTP报文构造；攻击者通过DevTools修改DOM或使用Burp拦截均可任意重写该字段值。
- 解决：审查所有GET与POST表单中的隐藏域、只读域与下拉框值，将一切来自客户端的参数统一标记为不可信输入并在服务端重新从Session派生身份。

2、重定向后遗漏exit导致响应体继续输出。

- 现象：未登录直接请求op1_mem.php时浏览器确实跳转回了登录页，但通过Burp Proxy查看原始HTTP302响应体仍能看到完整的HTML页面结构。
- 原因：PHP的header函数仅向响应缓冲区写入HTTP响应头，不会自动中止后续脚本执行，浏览器因遵循Location头而掩盖了实际下发的响应体。
- 解决：在所有鉴权失败或业务跳转的header(Location:...)语句后紧跟exit或die，并在回归测试中使用curl或Repeater关闭自动跟随跳转来核对响应体长度。

3、过度依赖单靠UUID掩盖对象授权缺失。

- 现象：团队将自增ID或可读用户名替换为随机UUID后认为已经修复水平越权，但在审计日志或分享链接暴露UUID后依然发生跨账号读取。
- 原因：不可预测标识符仅提高枚举成本，并未改变服务端缺少所有权校验的架构缺陷，属于安全性依赖隐蔽性的错误假设。
- 解决：UUID只能作为纵深防御中的辅助措施，必须与服务端对象级授权校验同时落地，确保即使标识泄露他人会话也无法通过鉴权。

4、只在登录入口做校验而忽略Session查询函数自身安全。

- 现象：排查业务页面时仅盯住$_GET参数，却忽略了inc/function.php里的check_op_login函数也直接拼接了Session变量执行SQL查询。
- 原因：团队常误以为Session数据天然安全，但如果历史写入点缺少严格校验或存在弱哈希设计，未参数化的鉴权SQL会扩大漏洞影响面。
- 解决：全量审计公共认证函数与数据库封装层，将check_op_login等查询全部改造为预处理语句，并对密码存储升级为password_hash与password_verify。

## 六、问题与解答

**问：为什么说认证和授权解耦是防范水平越权的关键架构原则？**

答：认证只负责确认当前请求由哪个合法主体发起，授权则负责判断该主体能否对特定对象执行特定操作。两者若混为一谈，开发人员往往在入口校验登录态后就默认后续数据操作全部合法。通过将对象级授权抽离为独立的服务层策略或数据访问层过滤条件，每条记录读取与修改都显式绑定当前主体身份，才能避免个别接口遗漏校验并让权限规则可集中审计与自动化回归测试。

**问：使用GET方式提交个人资料查询表单会带来哪些额外安全风险？**

答：GET参数直接拼接在URL查询字符串中，会被完整记录在浏览器历史记录、代理服务器日志、Web服务器access.log以及对外跳转时的Referer请求头内。当参数包含用户名、证件号或业务标识时，会大幅增加敏感信息与对象标识符的被动泄露面，同时也更容易被用于构造诱导点击的链接或配合缺少校验的接口完成越权探测，因此敏感读取与状态变更接口应谨慎设计参数载体与Referrer-Policy。

**问：如果业务确需支持管理员代查他人资料，应当如何正确改造接口？**

答：首先避免复用无权限区分的普通会员查询分支，或在同一接口中基于服务端Session角色实施明确的策略矩阵：普通会员强制忽略外部目标标识并仅返回本人记录，具备审计或客服角色的会话才允许指定目标标识。其次对代查操作实施最小字段脱敏、强认证二次确认与独立操作日志记录，记录查询人、被查对象、工单理由与时间戳，防止高权限账号被滥用或拖库。

**问：op1_mem.php中使用escape函数转义输入为何仍然不能阻止越权？**

答：escape函数底层通常用于处理SQL字符串引号等语法特殊字符，解决的是输入是否会篡改SQL语法结构的问题，即SQL注入风险。然而水平越权使用的是完全合法的普通用户名字符，不破坏任何SQL语法结构，转义后查询语句依然精确命中他人记录。这说明输入清洗和编码永远不能替代基于业务语义与会话身份的授权校验，两类防护针对的是完全不同的威胁模型。

**问：在多租户或ORM架构中如何系统性避免IDOR问题反复出现？**

答：最佳实践是在持久层或仓库层引入统一的租户与所有者作用域约束，例如通过全局查询拦截器自动在WHERE条件追加owner_id等于当前上下文用户ID，同时在控制器层采用DTO映射禁止直接将请求体绑定到实体模型。辅以自动化集成测试矩阵，在每次CI构建时使用账号A的令牌请求账号B的资源ID并断言返回403或404，能够从工程流程上把水平越权拦截在上线之前。

## 七、总结

- Authentication仅确认访问者身份，对象级Authorization必须在服务端每次访问单条数据时显式校验归属关系。
- 客户端传入的hidden字段、URL参数与Cookie均不可信，查询当前用户自身资料应直接从服务端Session派生身份。
- 所有鉴权失败后的header跳转必须紧跟exit终止脚本，并通过关闭自动跳转的抓包工具核对响应体。
- 数据查询转义无法替代授权校验，修复越权需同时落实参数化SQL、输出实体编码与越权拒绝审计日志。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASP授权安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)
