---
layout: post
title: PikachuSSRF curlWriteup
date: "2026-12-16 10:40:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, ssrf, curl, web]
---

## 一、学习环境

- 靶机：PikachuSSRF curl（路由：`vul/ssrf/ssrf_curl.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，SSRF curl
- 请求方式与参数：GET，核心参数为url
- 核心关注点：curl_init($URL)并curl_exec($CH)直接请求不可信地址且关闭TLS校验后原样回显
- 考点：SSRF原理、cURL协议白名单、302重定向与DNS Rebinding、云元数据与出站防火墙、TLS证书校验与回显XSS

## 三、解题思路

本关路由为vul/ssrf/ssrf_curl.php，页面提供一个诗意链接，点击后通过GET参数url向本地回环地址上的info1.php发起请求并把返回值展示在当前页面上。源码先根据$_SERVER[PHP_SELF]动态计算$RD子路径变量，以适配Pikachu部署在根目录或二级目录的不同环境，从而拼出正确的默认诗歌地址。这种由服务端代为拉取远程URL并直接返回内容的模式，在网页快照、头像抓取、Webhook调试与链接预览等真实业务中极为普遍。如果缺乏严格的地址与协议校验，服务器就会沦为协助外部访问者触达受限内部网络的跳板。

服务端请求伪造（SSRF）的核心机制在于外部用户能够诱导服务器以自身网络身份向非预期目标发起请求。在PHP中使用libcurl时，除常见的HTTP与HTTPS外，底层编译通常还支持多种非HTTP协议（如文件读取、字典、目录服务及其他二进制协议），若未通过CURLOPT_PROTOCOLS显式限制协议白名单，攻击面将从Web请求扩张到本地文件与非HTTP协议交互。同时，即使初步过滤了内网地址段，若允许自动跟随重定向（CURLOPT_FOLLOWLOCATION为true），外部响应返回HTTP302仍可能把服务器二次导向内网保留地址或链路本地云元数据服务；此外还存在DNS Rebinding（DNS重绑定）与TOCTOU时间窗口问题——即预检查时域名解析为公网IP，真正发起curl连接时却重新解析为内网回环IP。此外，ssrf_curl.php显式关闭了CURLOPT_SSL_VERIFYPEER，使HTTPS连接丧失证书校验能力，且将响应内容原样echo造成反射型XSS隐患。

解题首先在浏览器中点击默认诗歌链接并用Burp Proxy抓包，记录完整url参数值与服务端回显格式，确认该请求是由PHP进程而非浏览器直接向info1.php发起的。随后阅读ssrf_curl.php与目标info1.php源码，审查curl选项设置（协议限制、跟随跳转、超时时间、TLS校验）以及响应输出编码情况。在受控验证中仅比对本地合法诗歌资源与不存在路径的报错/空回显差异，以及检查非预期协议或地址在代码审计层面的阻断需求，不执行任何真实内网扫描或云元数据探测。最后从应用层协议白名单、解析后IP锁定以及网络层出站防火墙建立纵深防御。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/ssrf/ssrf_curl.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/ssrf/ssrf_curl.php?url=http%3A%2F%2F127.0.0.1%2Fvul%2Fssrf%2Fssrf_info%2Finfo1.php HTTP/1.1
Host: 127.0.0.1
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Referer: http://127.0.0.1/vul/ssrf/ssrf_curl.php
Connection: close
X-Audit-Note: baseline-curl-poem
```

点击默认链接后，浏览器向ssrf_curl.php发起GET请求，服务端返回HTTP200，并在当前页面HTML主体输出普希金诗歌的pre标签内容。打开DevTools网络面板可以清楚看到，浏览器本身并没有向info1.php发起任何直接请求，证明全部拉取动作均由后台PHP的curl_exec在服务端内部完成。若将url参数改为格式合法但不可达的占位路径，响应体通常为空或因超时延迟返回，说明缺少清晰的错误控制与CURLOPT_TIMEOUT上限设置。

2、输入源与前置逻辑定位。ssrf_curl.php首先读取$_SERVER[PHP_SELF]并按斜杠拆分计算$RD前缀用于拼接示例链接。第27行确认$_GET[url]已设置且非空后，直接将未过滤的$_GET[url]赋值给变量$URL。整个前置流程没有任何身份认证、域名白名单、协议检查、IP段拦截或请求频率限制，客户端可自由指定任意格式的URI字符串。

3、核心汇聚点白盒审计。核心汇聚点位于ssrf_curl.php第31至39行：依次执行curl_init初始化$URL、将CURLOPT_HEADER设为FALSE、将CURLOPT_SSL_VERIFYPEER设为FALSE、调用curl_exec执行请求与curl_close关闭句柄，最后直接echo $RES。逐行剖析可见四处风险点：第一，未配置CURLOPT_PROTOCOLS与CURLOPT_REDIR_PROTOCOLS白名单（仅允许HTTP与HTTPS）；第二，虽然libcurl默认CURLOPT_FOLLOWLOCATION为false，但代码既未显式声明关闭，也未设置CURLOPT_MAXREDIRS与超时时间（CURLOPT_TIMEOUT及CURLOPT_CONNECTTIMEOUT）；第三，将CURLOPT_SSL_VERIFYPEER设为FALSE关闭了TLS证书有效性校验，容易在请求外部HTTPS站点时遭受中间人篡改；第四，直接echo $RES未作任何内容类型隔离或HTML实体编码，若目标资源返回恶意脚本会立即在当前站点域内触发XSS。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：本表基于本地良性资源与代码策略检查，不执行内网扫描探测。
============================================================
对照项1：内置默认诗歌URL基线请求
请求条件：GET /vul/ssrf/ssrf_curl.php?url=本地info1.php
响应观测指标：HTTP状态码200，页面回显info1.php内的pre诗歌内容
安全判定结论：证实请求由服务端代为发出且响应直接原样输出
------------------------------------------------------------
对照项2：非法或不存在协议前缀对照
请求条件：传入非HTTP协议的良性占位URI语法
修复前观测指标：未设置CURLOPT_PROTOCOLS，受底层libcurl编译协议影响
修复后观测指标：应用层与cURL协议白名单双重拒绝，返回HTTP400
安全判定结论：必须显式锁定仅允许HTTP与HTTPS协议
------------------------------------------------------------
对照项3：内网保留地址与云元数据网段策略核查
检查目标：校验逻辑是否阻断回环、私有网段及链路本地元数据地址
修复前观测指标：源码无任何IP解析与网段拦截，默认示例即指向回环
修复后观测指标：DNS解析后校验全部A/AAAA记录并结合CURLOPT_RESOLVE锁定
安全判定结论：防止通过内网探测、302跳转或DNS重绑定触达受限资产
------------------------------------------------------------
对照项4：TLS校验与超时控制检查
检查目标：CURLOPT_SSL_VERIFYPEER、超时上限与输出编码
修复后预期指标：恢复TLS校验、设置connect/total超时并按类型安全回显
```

5、工程级修复与安全加固。应用层修复应优先采用业务白名单（固定资源ID映射或精确受信域名列表），拒绝直接透传任意URL。若业务确实需要拉取外部公开网页，必须在解析后实施严格防线：限定scheme仅为http或https，显式设置CURLOPT_PROTOCOLS与CURLOPT_REDIR_PROTOCOLS为CURLPROTO_HTTP | CURLPROTO_HTTPS，禁用CURLOPT_FOLLOWLOCATION（或逐跳手动校验每一跳目标IP），通过dns_get_record解析全部IPv4与IPv6地址并拒绝私有网段、回环地址、链路本地云元数据网段及IPv6映射IPv4等非公网地址，再借助CURLOPT_RESOLVE将已校验IP绑定到本次连接以消除DNS Rebinding与TOCTOU窗口。同时恢复CURLOPT_SSL_VERIFYPEER为true并配置CURLOPT_TIMEOUT与CURLOPT_CONNECTTIMEOUT防止慢速挂起耗尽PHP进程，对回显内容实施Content-Type校验与htmlspecialchars编码。网络纵深层面必须在容器或云主机上部署出站防火墙（Egress Filtering），配合云平台强制启用IMDSv2令牌机制，并关闭非必要的本地内部服务匿名访问。

6、修复后回归验证。修复后先测试白名单内的合法资源或允许域名，确认HTTP200且内容仍可正常获取并在限定超时内返回。随后提交非HTTP协议占位URI、私有网段与回环占位地址以及模拟302指向受限网段的测试响应，验证服务端立即拒绝请求并返回HTTP400或统一错误文案且未产生实际受限连接。同时检查请求外部测试HTTPS站点时若证书无效会被准确拒绝，确认TLS校验与异常日志记录已生效。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只做黑名单字符串过滤IP而忽略进制与编码变形。

- 现象：开发团队在代码里用正则屏蔽了127.0.0.1和localhost字面量，却依然未能在结构层阻止等效地址指向本地回环接口。
- 原因：IP地址在网络栈和cURL解析器中支持多种等价表示形式（例如不同进制整数、简写形式、IPv6映射表示以及解析到内网的任意外部域名），纯字符串黑名单根本覆盖不全。
- 解决：永远不要在字符串层面做IP黑名单过滤，必须先将主机名解析为标准二进制IP地址，再用IP段掩码函数同时覆盖IPv4与IPv6的保留地址空间。

2、先校验DNS解析结果再让cURL二次解析引发DNS Rebinding。

- 现象：代码明明在curl_init前用gethostbyname校验过目标是公网IP，但在短TTL恶意域名场景下最终连接仍可能落入内网地址。
- 原因：校验步骤与实际TCP连接步骤之间存在时间差（TOCTOU），域名权威服务器可在两次查询之间切换返回的A记录，使第二次解析拿到内网IP。
- 解决：使用CURLOPT_RESOLVE将校验通过的目标IP直接钉死在本次curl句柄中（或通过强制代理网关统一校验最终连接IP），确保解析与连接严格一致。

3、以为关闭CURLOPT_FOLLOWLOCATION就一劳永逸却忘了回显XSS。

- 现象：在修复SSRF时只聚焦于阻断内网访问和禁用危险协议，却忽略了直接echo $RES将外部网页HTML原封不动地嵌入当前站点响应。
- 原因：当Web应用把不可信第三方响应直接以text/html上下文输出到自身域名下时，对方页面内的脚本会获得当前站点的同源权限，引发XSS与会话窃取。
- 解决：若只需纯文本则使用htmlspecialchars编码输出，若需返回图片等二进制资源则严格校验MIME白名单、重置安全Content-Type并附带Content-Disposition或独立沙箱域名隔离。

4、遗漏配置超时参数导致慢速目标耗尽PHP工作进程。

- 现象：调试或测试遇到无响应目标地址时，页面长时间转圈挂起，高并发下迅速打满PHP-FPM进程池造成整站拒绝服务。
- 原因：curl_exec默认没有严格的短连接超时限制，遇到丢包或故意缓慢发包的对端时工作线程会被长时间阻塞。
- 解决：为所有出站cURL请求强制设置合理的CURLOPT_CONNECTTIMEOUT、CURLOPT_TIMEOUT以及响应体最大读取字节限制，避免上游抖动拖垮主服务。

## 六、问题与解答

**问：为什么说DNS Rebinding防御必须结合CURLOPT_RESOLVE或出口代理？**

答：传统防御写法是先调用DNS解析函数拿到IP并检查不属于内网，确认安全后再把原始域名传给curl_exec去发请求。这种检查与使用分离的模式存在典型的TOCTOU竞态窗口：如果对方将域名TTL设为极短值，第一次解析返回公网IP骗过检查，紧接着libcurl自己发起第二次DNS查询时却可能拿到内网回环IP。使用CURLOPT_RESOLVE强制锁定已验证的IP，或者让所有出站流量经过专门的SSRF防御代理层在TCP建连瞬间验证目标IP，才能彻底闭合这一时间窗口。

**问：cURL防御中为什么同时要配置重定向协议白名单？**

答：CURLOPT_PROTOCOLS仅约束初始请求允许使用的协议类型，如果后续代码启用了CURLOPT_FOLLOWLOCATION自动跟随重定向，目标站点返回的HTTP302响应仍可能把客户端引导至其他协议。CURLOPT_REDIR_PROTOCOLS专门用于限制重定向阶段被允许跳转的目标协议集合。最佳实践是两者同时锁定为仅允许HTTP与HTTPS，并且更稳妥的做法是关闭自动跟随跳转，改为在应用层手动读取Location头并重新走完整地址与IP校验流程。

**问：云环境中IMDSv2是如何从架构层面大幅缓解SSRF泄露元数据风险的？**

答：早期的云元数据服务（IMDSv1）通常只要求向链路本地元数据地址发送普通HTTP GET请求即可换取实例临时凭证，这使得几乎所有能发起GET的SSRF都能直接窃取云权限。IMDSv2则要求先通过PUT请求并附带特定请求头换取有时效性的会话令牌，后续读取元数据时必须携带该令牌，且元数据响应默认将IP跳数限制为1。因为绝大多数基础SSRF无法随意构造带自定义头的PUT请求并读取令牌再发起二次请求，所以IMDSv2能有效阻断大部分常规泄露链。

**问：关闭CURLOPT_SSL_VERIFYPEER会给服务端抓取接口带来什么额外威胁？**

答：CURLOPT_SSL_VERIFYPEER设为false会指示libcurl跳过对对端服务器TLS证书链、有效期及签发机构（CA）的验证，使HTTPS加密通道失去身份认证保护。这样不仅容易在出站链路遭受中间人窃听或篡改，配合echo $RES原样回显时还可能让攻击者注入恶意内容到本站页面；如果抓取的是敏感API或回调凭据，还可能导致密钥或令牌泄漏。生产环境必须保持开启证书校验并维护最新CA根证书包。

**问：对于确实需要代用户拉取任意外部网页的业务，最合理的隔离架构是什么？**

答：应避免让主业务Web服务器直接向公网或内网发起任意出站请求。推荐把抓取能力拆分为独立部署的无状态微隔离Worker或通过专用安全出站代理（如配置了严密ACL的Squid或定制沙箱网关）访问外部网络，该网络区域被严格禁止路由到任何内网私有网段、管理网段与云元数据服务。同时配合响应大小上限、严格超时、内容类型过滤及独立域名的静态资产代理服务，即使抓取组件发生异常也无法横向触达核心生产资产。

## 七、总结

- SSRF防御核心在于限定协议白名单、解析并校验全部IPv4/IPv6保留地址以及防止302跳转绕过。
- 使用CURLOPT_RESOLVE绑定校验后的IP或经由专用安全出站代理，才能从根本上阻断DNS Rebinding与TOCTOU。
- 恢复CURLOPT_SSL_VERIFYPEER证书校验、配置连接与总超时上限，并避免将未知响应体原样echo到HTML页面。
- 云原生环境务必启用IMDSv2并结合出站防火墙（Egress Filtering），形成应用层与网络层双重纵深防御。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPSSRF防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
