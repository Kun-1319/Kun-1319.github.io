---
layout: post
title: PikachuXXE漏洞Writeup
date: "2026-12-16 10:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, xxe, xml, web]
---

## 一、学习环境

- 靶机：PikachuXXE漏洞（路由：`vul/xxe/xxe_1.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，XXE漏洞
- 请求方式与参数：POST，核心参数为xml、submit
- 核心关注点：simplexml_load_string配合LIBXML_NOENT标志显式开启实体替换并直接回显
- 考点：XML DTD与外部实体、libxml2与LIBXML_NOENT、libxml_disable_entity_loader版本演进、禁用DTD与输出转义

## 三、解题思路

本关模拟了一个接收并解析XML文本数据的简易API接口页面，表单提供单个文本输入框xml及提交按钮submit，以POST方式提交至xxe_1.php。页面右上角提示学习者先掌握XML声明、DTD文档类型定义与文档元素等基础知识，表明本关聚焦于XML解析器行为本身的安全边界。服务端解析提交的XML文本后，直接将根节点的字符内容包裹在pre标签中返回至浏览器界面。虽然前端交互极其简洁，但在真实企业业务中，类似解析点广泛存在于SOAP接口、文档导入、支付回调与配置文件上传等功能里。

XML外部实体注入（XXE）源于XML解析器在处理不可信文档时允许解析DTD（文档类型定义）及其声明的实体引用。在现代libxml2（版本大于等于2.9.0）中，解析器默认已经禁用外部实体自动替换以降低风险；然而xxe_1.php的作者为了在较新环境中演示该机制，显式向simplexml_load_string传入了LIBXML_NOENT标志，从而重新开启了实体替换解析行为。与此同时，PHP早期常见的防御函数libxml_disable_entity_loader在PHP8.0及以上版本中已被废弃，因为新版本底层libxml默认已关闭外部网络与本地实体加载，只要开发代码不主动传入LIBXML_NOENT或LIBXML_DTDLOAD等危险选项即可避免。除潜在的外部资源访问与实体扩展拒绝服务风险外，本关将解析出的$data直接嵌入pre标签输出，同样缺乏HTML实体编码防护。

审计首先通过浏览器或Burp Proxy提交一段最简单的良性XML文档（例如不含DTD声明的普通节点），观察请求参数xml与submit的结构以及页面回显形态。随后阅读xxe_1.php源码，重点核查libxml解析函数名称、所传递的选项位掩码常量、PHP运行环境的LIBXML_VERSION以及错误抑制处理。在受控验证中仅对照正常纯数据XML与包含语法错误的XML或被拒DTD结构的解析差异，不构造或投递外部文件读取实体与内网探测语句。最后从禁用危险解析标志、拒绝DTD声明、配置防扩展限制与更换数据格式四个层面制定修复方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/xxe/xxe_1.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /vul/xxe/xxe_1.php HTTP/1.1
Host: 127.0.0.1
User-Agent: Mozilla/5.0
Content-Type: application/x-www-form-urlencoded
Content-Length: 49
Accept: text/html
Accept-Language: zh-CN
Referer: http://127.0.0.1/vul/xxe/xxe_1.php
Connection: close

xml=%3Cnote%3Ehello%3C%2Fnote%3E&submit=%E6%8F%90%E4%BA%A4
```

向xxe_1.php提交无害的XML元素<note>hello</note>及submit参数后，服务端返回HTTP200，页面表单下方新增<pre>hello</pre>文本回显。如果请求中缺失submit参数或xml内容为空，服务端跳过解析分支直接返回空白结果区；如果提交语法不合法的XML字符串，则因parse失败返回提示文字XML声明、DTD文档类型定义、文档元素这些都搞懂了吗。通过对比响应体即可确认当前接口直接将XML根元素文本内容原样渲染进HTML的pre标签内。

2、输入源与前置逻辑定位。xxe_1.php第44行在确认$_POST[submit]已设置且$_POST[xml]非空后，直接把原始POST字段$_POST[xml]赋值给变量$xml。在此之前没有任何身份认证、Content-Type一致性限制、报文长度阈值检查，也没有提前扫描或拒绝包含DOCTYPE与ENTITY关键词的文档结构。需要留意的是，如果客户端使用application/xml作为原生请求体而非表单字段提交，当前脚本的$_POST[xml]条件并不会命中，这也是抓包基线分析阶段必须先核对的地方。

3、核心汇聚点白盒审计。核心汇聚点位于xxe_1.php第49行：以@错误抑制符调用simplexml_load_string并传入SimpleXMLElement类名与LIBXML_NOENT标志。此处最关键的问题是显式传入了LIBXML_NOENT常量，该标志指示libxml2执行实体替换，会覆盖现代版本默认的保守安全行为；同时函数调用前加上了@错误抑制符，隐藏了解析警告与安全策略异常，不利于日志审计与告警监控。当$data求值为真时，第51行直接执行$html.=pre标签包裹{$data}，未经过htmlspecialchars转义，导致包含HTML特殊字符的XML文本值可以直接影响页面DOM渲染。另外需要注意的是，如果XML中包含空文本节点或自闭合标签，SimpleXMLElement对象在布尔上下文中可能表现为假值，从而误走入错误提示分支。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：本表仅记录良性XML与格式异常对照，不包含外部实体读取载荷。
============================================================
对照项1：无害纯数据XML基线输入
请求条件：POST表单xml=<note>hello</note>与submit=提交
响应观测指标：HTTP状态码200，页面回显<pre>hello</pre>
安全判定结论：确认解析器正常运行且输出直接嵌套于pre标签
------------------------------------------------------------
对照项2：畸形XML语法异常输入
请求条件：POST表单xml=<note>unclosed与submit=提交
响应观测指标：HTTP状态码200，页面输出基础语法提示文案
安全判定结论：解析失败被@抑制，建议记录受控安全日志而非静默吞错
------------------------------------------------------------
对照项3：含DOCTYPE声明的结构性拒绝验证
请求条件：使用不含外部资源的良性DTD结构验证修复策略
修复前观测指标：解析器接受DTD并启用LIBXML_NOENT实体替换
修复后观测指标：前置检查或安全解析器直接拒绝DOCTYPE并返回HTTP400
安全判定结论：彻底阻断外部与内部实体扩展的语法入口
------------------------------------------------------------
对照项4：运行时libxml配置与输出转义检查
检查目标：确认移除LIBXML_NOENT并核验htmlspecialchars编码生效
预期结论：含特殊尖括号的纯文本仅按字面量渲染，不触发DOM解释
```

5、工程级修复与安全加固。代码层最根本的修复是移除LIBXML_NOENT、LIBXML_DTDLOAD与LIBXML_DTDATTR等危险解析标志，并在业务不依赖DTD时严格禁止输入包含DOCTYPE或ENTITY声明；对于PHP7及更早运行环境（或libxml小于2.9.0），显式调用libxml_disable_entity_loader(true)并在解析完成后恢复原状态。在PHP8及以上环境由于底层默认安全且该函数已废弃，重点是严控选项位掩码、使用XMLReader或严格校验后的DOMDocument、禁用网络访问选项（LIBXML_NONET）并显式限制输入大小防止实体膨胀类拒绝服务。输出层对回显的XML文本节点一律使用htmlspecialchars按ENT_QUOTES与UTF-8选项转义，同时移除@抑制符并启用受控日志记录畸形或疑似含DTD的请求。架构层面，如果新业务无需复杂的XML属性与命名空间特性，建议优先使用JSON替代XML；同时在出站防火墙与容器网络策略上限制Web服务对非必要内网地址与外部主机的访问，形成纵深防御。

6、修复后回归验证。修复后首先重新提交基线无害XML<note>hello</note>与submit参数，验证页面仍能正常返回HTTP200并准确回显hello文本。随后提交包含无害DOCTYPE声明的测试文档、畸形XML标签以及超过阈值的大型请求体，预期服务端统一拒绝处理并返回HTTP400或安全错误提示，同时检查应用日志确认可追踪异常来源。最后提交包含普通尖括号转义内容的良性文本节点，确认页面源码中特殊字符已被编码为HTML实体而非作为标签渲染。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误以为PHP版本升级后就绝对不会出现XXE。

- 现象：开发团队确认服务器已升级至PHP8与libxml2新版本后，认为无需审计XML解析函数调用参数，忽略了代码中手动传入的LIBXML_NOENT选项。
- 原因：libxml2大于等于2.9.0确实默认禁用了外部实体解析，但开发人员若为了兼容旧功能或调试而显式传入LIBXML_NOENT或LIBXML_DTDLOAD，仍会人为重新打开危险开关。
- 解决：在静态代码审计中全量搜索simplexml_load_string、DOMDocument::loadXML与XMLReader::XML等函数，逐一检查是否传递了危险的libxml常量。

2、在PHP8环境盲目调用已废弃的libxml_disable_entity_loader。

- 现象：照搬网上老旧加固文章添加libxml_disable_entity_loader(true)后，PHP8.0及以上环境不断抛出Deprecated告警污染日志甚至触发异常处理。
- 原因：PHP8.0起已废弃libxml_disable_entity_loader，因为所依赖的新版libxml2本身已默认禁止外部实体加载，旧函数在线程安全环境下也存在全局状态副作用。
- 解决：依据实际PHP与libxml版本采取适配策略：旧环境保留该函数保护，PHP8环境移除废弃调用并确保绝不传递LIBXML_NOENT与LIBXML_DTDLOAD等标志，同时拒绝DTD输入。

3、只关注表单POST字段而忽视忽略Content-Type或无回显场景。

- 现象：在Burp中把请求改成application/xml裸请求体直接发送后发现页面毫无反应，误判接口没有解析XML。
- 原因：xxe_1.php仅读取$_POST[xml]且要求存在submit字段，而真实企业API常通过php://input接收原生XML并在后台异步解析，甚至完全不向响应体回显解析内容（盲XXE）。
- 解决：测试与审计时先核对后端读取载体是$_POST还是php://input；防护上绝不能因为接口无回显就放松防御，必须对所有异步与后台XML解析器一视同仁地禁用外部实体。

4、忽略实体扩展引发的拒绝服务与日志噪音。

- 现象：即使阻断了外部文件与网络实体访问，若仍允许内部DTD实体定义，解析器依旧可能因递归嵌套实体扩展消耗大量CPU与内存。
- 原因：LIBXML_NOENT不仅影响外部实体替换，也会驱动内部参数与常规实体展开；在缺乏大小与DTD限制时容易演变成资源耗尽问题。
- 解决：在业务无需DTD时直接从语法层与网关层拦截DOCTYPE声明，同时限制请求体最大字节数与XML解析超时阈值。

## 六、问题与解答

**问：LIBXML_NOENT标志在PHP底层具体改变了XML解析器的什么行为？**

答：LIBXML_NOENT的字面含义是No Entities，初看容易被开发人员误解为禁用实体，实际上它恰恰表示解析结果中不保留未解析的实体引用节点，也就是强制解析器将文档里的实体替换并展开为对应的真实内容。因此在现代libxml2默认关闭外部实体替换的安全前提下，传入LIBXML_NOENT反而重新激活了实体扩展与替代路径，是代码审计中必须重点标记的高危常量之一。

**问：如果接口完全不向客户端回显解析结果，XXE漏洞是否还有实际危害？**

答：依然具有严重危害，这类场景通常称为盲XXE（Blind XXE）。虽然响应体中没有直接打印实体内容，但解析器仍然会在后台主动尝试解析DTD并可能引发异常网络外连、内网服务端请求探测或高CPU/内存消耗。因此不能抱着不回显就没事的侥幸心理，必须在解析器配置层彻底禁用DTD与外部实体，并在网络出站侧严格收紧Web服务的访问边界。

**问：为什么防XXE不应只靠正则过滤SYSTEM或file关键字？**

答：黑名单正则匹配极易因XML协议自身的灵活性被绕过，例如字符编码切换（UTF-16或UTF-7）、参数实体间接引用、XML注释分割、多余空白换行以及其他协议支持，都会让简单的关键词拦截失效。可靠防御应落在解析器语义层：禁用外部实体解析标志、使用支持关闭DTD的解析选项或在安全上下文中用JSON等不包含外部引用语义的轻量格式替代XML。

**问：在现代微服务中除了显式XML API，还有哪些隐蔽位置容易出现XML解析风险？**

答：许多看似与XML无关的业务功能在底层同样依赖XML解析器，例如SVG矢量图片上传与服务端转码预览、Office文档（DOCX/XLSX本质上是压缩后的XML包）导入与报表解析、SAML单点登录断言校验、RSS订阅抓取以及SOAP和WebDAV接口。安全团队在排查资产时应统一梳理所有文档处理组件并确保底层解析库采用严格的安全默认配置。

**问：对于已经部署的旧系统，如何在不重写代码的前提下建立临时纵深防御？**

答：首先可以在WAF或反向代理层针对不需要DTD的特定API路径拦截包含DOCTYPE与ENTITY声明结构的请求，并设置合理的请求体大小上限；其次在网络层面通过主机防火墙或安全组实施严格的出站访问控制（Egress Filtering），仅允许Web服务器访问必要的数据库与下游依赖端口；同时确保Web进程以低权限账户运行且无法读取敏感配置文件，为正式代码修复争取时间窗口。

## 七、总结

- 切勿被LIBXML_NOENT字面名称误导，它实际启用实体替换展开，会重新打开现代libxml2默认关闭的危险行为。
- PHP8已废弃libxml_disable_entity_loader，加固重点在于移除危险标志位、禁用DTD声明及限制输入体积。
- 文件上传与文档转换（SVG、DOCX等）同样包含隐式XML解析器，排查面不应局限于显式XML接口。
- 对于解析后回显的XML文本仍须使用htmlspecialchars转义，并结合出站防火墙降低盲XXE带来的网络风险。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPXXE防护指南](https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html)
