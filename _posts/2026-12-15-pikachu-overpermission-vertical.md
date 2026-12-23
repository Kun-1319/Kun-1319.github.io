---
layout: post
title: Pikachu垂直越权Writeup
date: "2026-12-15 10:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, overpermission, privilege-escalation, web]
---

## 一、学习环境

- 靶机：Pikachu垂直越权（路由：`vul/overpermission/op2/op2_admin.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，垂直越权
- 请求方式与参数：GET/POST，核心参数为id（op2_admin.php删除参数）、username/password/sex/phonenum/email/address/submit（op2_admin_edit.php新增参数）
- 核心关注点：op2_admin_edit.php缺失level角色校验导致低权限新增会员，op2_admin.php使用GET直接拼接id删除记录
- 考点：RBAC模型、Default-Deny默认拒绝原则、功能级授权失效、GET状态变更与CSRF、未加引号数字型SQL拼接

## 三、解题思路

本关构建了一个包含双角色权限分层的简易后台管理系统，登录入口op2_login.php根据users表中的level字段区分超级管理员（level等于1）与普通用户（level等于2）。超级管理员登录后跳转至op2_admin.php，界面左侧提供查看用户列表与添加用户（op2_admin_edit.php）入口，列表页每行还带有删除操作链接。普通用户登录后则被导向op2_user.php，页面明确提示仅有查看权限且不渲染添加或删除按钮。这种仅依赖前端导航差异隔离高低权限菜单的后台设计，在真实企业系统中非常常见，一旦某个子页面遗漏角色校验便会诱发垂直越权。

垂直越权在OWASP体系中属于功能级授权失效（Broken Function Level Authorization），其根源在于未落实基于角色的访问控制（RBAC）与默认拒绝（Default-Deny）原则。对比同目录源码可以发现，op2_admin.php同时检查了check_op2_login($link)以及$_SESSION[op2][level]不等于1并调用exit，但负责写入数据的op2_admin_edit.php却只检查了登录状态而完全遗漏了level角色判断。与此同时，op2_admin.php使用HTTP GET方法携带id参数直接执行删除语句，且对数字型id仅做字符串转义而未加引号或强转整型，还缺少防CSRF令牌，将高危管理操作暴露在链接点击与伪造请求风险之下。此外，op2_user.php同样缺少跳转后的exit以及输出层的htmlspecialchars转义，导致多页面防护强度极不均衡。

审计时不应只盯着主入口op2_admin.php，而要枚举同目录下所有管理端点，包括op2_login.php、op2_user.php、op2_admin.php与op2_admin_edit.php。首先以低权限与高权限两类角色分别登录并抓包绘制接口权限矩阵，重点比对哪些写操作端点仅隐藏了前端菜单却未在后端强制校验角色。随后逐行对比各页面的前置鉴权语句、exit终止情况、HTTP动词选择及数据库写操作写法，定位op2_admin_edit.php的权限断层与op2_admin.php的GET删除隐患。最后构造受控的权限矩阵对照实验，并提出集中式RBAC中间件与安全写接口改造方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/overpermission/op2/op2_admin.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/overpermission/op2/op2_admin.php HTTP/1.1
Host: 127.0.0.1
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Cookie: PHPSESSID=example_admin_session_token
Referer: http://127.0.0.1/vul/overpermission/op2/op2_login.php
Connection: close
X-Audit-Note: baseline-admin-list
```

管理员登录后浏览器访问op2_admin.php返回HTTP200，页面渲染完整member表数据及右侧删除链接（格式为op2_admin.php?id=数值），左侧导航栏指向op2_admin_edit.php。普通用户登录后访问op2_user.php仅看到无操作列的只读表格；若该普通用户直接请求op2_admin.php，会被响应302并附带Location头跳回op2_login.php。但当普通用户会话直接请求op2_admin_edit.php时，服务端依然返回HTTP200与新增用户表单，证实后台菜单隐藏并未同步转化为服务端角色拦截。

2、输入源与前置逻辑定位。op2_login.php接收POST提交的username与password，匹配users表后依据$data[level]的值将username、sha1(md5(password))及level写入$_SESSION[op2]数组并分别跳转至op2_admin.php或op2_user.php。值得关注的是op2_login.php中两处header跳转均未跟随exit，且文件末尾用于清除旧会话的注释代码处于停用状态。进入op2_admin.php后，第23行同时校验check_op2_login($link)为真且$_SESSION[op2][level]等于1并在拒绝分支内调用exit终止；而op2_admin_edit.php第22行却仅校验了check_op2_login($link)为真，遗漏了对level等于1的校验。这种鉴权逻辑分散复制粘贴在各PHP文件顶部的模式，是造成子页面权限漏检的直接诱因。

3、核心汇聚点白盒审计。第一处高危汇聚点位于op2_admin_edit.php的POST处理分支：当提交username与password非空时，代码将$_POST整体传入escape转义后直接执行insert into member语句创建新账号，全程没有校验$_SESSION[op2][level]，使level等于2的普通用户也能越权写入后台数据。第二处汇聚点位于op2_admin.php的GET删除分支：只要isset($_GET[id])便执行delete from member where id=变量，由于未对id做intval强制类型转换且SQL中未加引号，escape的字符串转义无法约束数字型注入语义，同时GET方法配合无CSRF令牌使管理员访问诱导链接即可误删记录。第三处差异点在于HTML转义不一致：op2_admin.php对表格五列调用了htmlspecialchars，而op2_user.php直接回显$data字段，留下跨站脚本隐患。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：本表记录不同角色会话访问op2管理端点的受控矩阵对照。
============================================================
对照项1：高权限会话访问列表页（op2_admin.php）
请求条件：Session中level=1，请求GET /vul/overpermission/op2/op2_admin.php
响应观测指标：HTTP状态码200，正常展示用户列表与管理菜单
安全判定结论：符合管理员角色预期权限
------------------------------------------------------------
对照项2：低权限会话直连列表页（op2_admin.php）
请求条件：Session中level=2，请求GET /vul/overpermission/op2/op2_admin.php
响应观测指标：HTTP状态码302跳转至op2_login.php且响应体为空
安全判定结论：列表页主入口已完成角色拦截与exit终止
------------------------------------------------------------
对照项3：低权限会话直连新增页（op2_admin_edit.php）
请求条件：Session中level=2，访问op2_admin_edit.php页面
修复前观测指标：HTTP状态码200并可提交新增表单写入member表
修复后观测指标：HTTP状态码403或无体302拦截，数据库无新增记录
安全判定结论：修复前存在明确的功能级垂直越权缺陷
------------------------------------------------------------
对照项4：管理页删除动作HTTP方法检查
检查目标：op2_admin.php删除接口是否使用GET且缺少CSRF令牌
修复后预期指标：仅接受带有效CSRF令牌的POST/DELETE请求
安全判定结论：杜绝预加载与跨站链接触发的意外数据删除
```

5、工程级修复与安全加固。核心修复是废弃各页面分散复制的鉴权代码，抽离统一的集中式RBAC授权函数（如require_role(1)），遵循Default-Deny原则默认拒绝一切未显式授权的角色访问，并在op2_admin_edit.php等所有子接口强制调用且在拒绝分支返回HTTP403或带exit的跳转。管理端删除接口必须从GET重构为POST或DELETE方法，附加与Session绑定的一次性CSRF令牌，并对id参数使用filter_var或(int)强转整型后配合预处理语句执行删除。同时在op2_login.php的header跳转后补齐exit，切换账号时先调用session_regenerate_id(true)防止会话状态残留，统一在op2_user.php与所有回显页面落实htmlspecialchars输出编码。纵深防御层面建议为管理后台单独部署内网或VPN访问控制、强密码策略与全量敏感操作审计日志，明确记录操作人、角色、目标记录及执行结果。

6、修复后回归验证。修复完成后构建角色测试矩阵：分别使用虚构的普通用户（level等于2）与管理员（level等于1）账号登录，逐一请求op2_admin.php、op2_admin_edit.php以及删除接口。确认普通用户访问任何管理员读取或写入端点均被服务端返回403或无响应体的302且数据库行数无变化，管理员在携带合法CSRF令牌时仍可正常查看、新增和删除记录。额外测试直接以GET方式访问带id参数的删除链接，验证服务端拒绝执行删除操作并记录相应安全审计日志。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只测试管理员主页面而漏审子功能页面。

- 现象：在测试op2_admin.php时看到低权限用户被成功重定向回登录页，便误判整个模块无垂直越权漏洞，遗漏了左侧链接指向的op2_admin_edit.php。
- 原因：真实项目中新增、编辑、导出与批量删除往往拆分为独立脚本，开发者常只给首页加上了角色判断却忘记同步保护所有写操作端点。
- 解决：先通过管理员账号完整点击所有菜单和按钮建立接口清单，再切换到低权限账号逐一重放每个独立URL与写接口，形成完整的权限覆盖矩阵。

2、把前端菜单隐藏当作完整的RBAC实现。

- 现象：普通用户进入op2_user.php后看不到添加用户和删除链接，以为系统已经实现读写权限分离，但直接访问对应URL即可绕过界面限制。
- 原因：前端菜单与按钮渲染只影响交互体验，HTTP接口本身是无状态且可被直接构造请求的，没有服务端校验就等于敞开大门。
- 解决：遵循前后端分离的鉴权观念，将权限校验下沉至统一的后端路由中间件或控制器基类，确保接口即使脱离前端页面仍能严格拦截越权。

3、对未加引号的数字型SQL参数误用字符串转义。

- 现象：看到代码对$_GET[id]调用了escape函数便认为delete语句已经防注入，忽视了SQL模板里id两侧并没有单引号包裹。
- 原因：mysqli_real_escape_string等转义函数主要转义引号与反斜杠等字符串边界字符，在无引号的数值上下文中根本无法阻止表达式注入。
- 解决：所有SQL操作统一迁移到预处理语句绑定参数类型；若临时保留旧写法，也必须先用ctype_digit或intval做严格的整数白名单校验。

4、忽略同一会话切换账号或未清理旧Session状态。

- 现象：先以管理员登录浏览器后未点退出直接打开op2_login.php换普通用户登录，调试时出现权限级别混淆或历史数据误判断。
- 原因：源码中注释掉了进入登录页时清除旧Session的代码，且登录成功时未重新生成PHPSESSID，容易在测试或共享终端场景引发会话混淆。
- 解决：测试时为不同角色使用独立的浏览器无痕窗口或Burp Cookie容器；服务端在每次登录成功和权限变更时调用session_regenerate_id(true)。

## 六、问题与解答

**问：水平越权与垂直越权在威胁模型和修复重点上有何核心差异？**

答：水平越权发生在权限等级相同但归属不同的用户之间，核心缺口是未核验目标数据记录的所有者，修复重点在资源归属过滤（ABAC或所有者绑定）。垂直越权发生在低权限角色试图执行高权限功能之间，核心缺口是未核验主体角色能否调用某个接口或动作，修复重点在功能级权限矩阵（RBAC与Default-Deny）。真实系统往往同时存在两类风险，因此需要功能级校验与对象级校验双重落地。

**问：为什么集中式授权中间件比逐页编写if判断更可靠？**

答：逐页复制粘贴if判断会随着接口数量增长快速退化，开发人员在新增子页面或重构旧脚本时极易漏写角色检查，也容易出现不同页面错误码和exit处理不一致的问题。采用集中式中间件或声明式注解配合Default-Deny策略，未显式登记权限要求的路由在框架层直接拒绝访问，将安全默认值反转，同时方便安全团队在一处配置文件中全局审查全站角色权限映射关系。

**问：为什么管理后台的删除操作绝对不应使用HTTP GET方法？**

答：HTTP语义规定GET属于安全且幂等的方法，不应产生服务端数据变更副作用。使用GET执行删除会带来多重隐患：浏览器预读取、搜索引擎爬虫或杀毒软件链接扫描可能意外触发删除；URL容易残留在日志与Referer中；且攻击者只需在第三方网页嵌入图片标签就能在管理员无感知的情况下发起跨站请求伪造。因此所有新增、修改、删除动作必须使用POST或DELETE并配齐CSRF令牌。

**问：拒绝垂直越权请求时返回HTTP403与302跳转登录页各有什么利弊？**

答：对于未认证用户（不知道是谁），返回HTTP401或302跳转登录页符合语义；但对于已经登录却权限不足的合法用户（知道是谁但无权访问），直接返回HTTP403 Forbidden更为清晰准确。若对所有权限不足也返回302到登录页，不仅容易让前端单页应用陷入无限重定向循环，也会掩盖接口监控指标中真实的越权告警比例。API接口通常推荐统一JSON格式的403响应且不泄露内部角色细节。

**问：在检查垂直越权修复时，如何利用自动化手段避免回归遗漏？**

答：可以在CI流水线中维护一份YAML格式的接口权限矩阵文件，列出每个路由的HTTP方法及允许访问的角色集合，再编写集成测试脚本在每次代码合入时分别携带匿名、普通用户与管理员凭证遍历所有端点。只要低权限角色访问受限路由未返回预期的403或401状态码，或者触发了数据库写操作副作用，测试立即阻断发布。这种契约测试能有效防止后续新增子接口时再次发生权限漏配。

## 七、总结

- 垂直越权的典型成因是主入口有校验而子功能页漏检，必须基于完整接口清单逐一核验角色边界。
- 集中式RBAC中间件与Default-Deny默认拒绝策略远比逐页复制if判断更可维护且不易漏配。
- 高危管理写操作禁用HTTP GET，必须配合POST/DELETE方法、CSRF令牌与参数化SQL共同防护。
- 登录与角色切换时必须刷新Session ID，并在所有未授权重定向后立即执行exit终止脚本。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASP授权安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)
