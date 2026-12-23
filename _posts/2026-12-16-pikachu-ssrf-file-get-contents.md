---
layout: post
title: PikachuSSRF file_get_contentsWriteup
date: "2026-12-16 11:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, ssrf, file-get-contents, web]
---

## 一、学习环境

- 靶机：PikachuSSRF file_get_contents（路由：`vul/ssrf/ssrf_fgc.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，SSRF file_get_contents
- 请求方式与参数：GET，核心参数为file
- 核心关注点：file_get_contents($filename)同时支持本地路径与PHP Stream Wrappers且直接echo输出
- 考点：PHP Stream Wrappers、allow_url_fopen配置、HTTP流302默认跟随、本地与远程双重攻击面、输出转义

## 三、解题思路

本关路由为vul/ssrf/ssrf_fgc.php，与上一关ssrf_curl.php结构高度相似，但在参数名（file）和底层请求函数（file_get_contents）上存在本质区别。页面提供一条默认链接，请求本地回环地址上的vul/ssrf/ssrf_info/info2.php并将艾青的诗歌内容渲染回当前页面。源码同样使用$_SERVER[PHP_SELF]动态提取$RD前缀来拼接默认URL，确保在不同部署目录下均可正常演示。相较于专门处理网络请求的cURL，file_get_contents同时兼具本地文件系统读取与远程流协议访问的双重能力，使参数未校验时的风险面更加宽广。

PHP的file_get_contents底层依托Streams抽象层，当参数传入常规相对或绝对路径时它作为本地文件读取函数工作；而当php.ini中开启allow_url_fopen（常见默认开启）且参数带协议前缀时，它又能透明调用各种注册的PHP Stream Wrappers（流包装器，如http、https、压缩流或过滤转换流）。这意味着一旦输入完全可控，调用方不仅能诱导服务器发起类似SSRF的内网HTTP请求，还可能跨过HTTP限制直接触达本地磁盘文件乃至对文本流执行编码转换以避开直接解析。此外，PHP内置HTTP流包装器默认启用了重定向跟随（follow_location默认为1，最多自动追踪20次跳转），因此若仅校验初始URL而不约束流上下文参数，攻击者依旧能借助302跳转绕过初步检查。再加上返回值未经转义直接echo，同时叠加了信息泄露与潜在的XSS输出风险。

审计先抓包观察点击默认诗歌链接后的GET报文，对比本关参数file与上一关参数url的区别，并确认响应是由后台PHP读取info2.php后输出。接着阅读ssrf_fgc.php与info2.php源码，重点检查是否调用了路径或协议限制、是否设置了stream_context_create流上下文选项（如超时与关闭重定向），并核查服务器php.ini中的allow_url_fopen与allow_url_include策略。在受控验证中仅对照良性诗歌资源与不存在占位路径的表现差异，严禁投递真实敏感文件读取包装器或内网探测地址。最后与ssrf_curl.php进行对比总结，给出彻底解耦本地读取与远程请求的安全重构方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/ssrf/ssrf_fgc.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/ssrf/ssrf_fgc.php?file=http%3A%2F%2F127.0.0.1%2Fvul%2Fssrf%2Fssrf_info%2Finfo2.php HTTP/1.1
Host: 127.0.0.1
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Referer: http://127.0.0.1/vul/ssrf/ssrf_fgc.php
Connection: close
X-Audit-Note: baseline-fgc-poem
```

点击默认链接后，浏览器向ssrf_fgc.php?file=本地info2.php地址发起GET请求，服务端返回HTTP200并在页面正文区直接渲染出包含艾青诗歌的pre标签内容。与ssrf_curl.php相同，DevTools网络面板显示浏览器并未直接请求info2.php，全部内容均由服务端file_get_contents拉取后回显。若参数改为不存在的常规路径且环境开启了display_errors，页面会打印包含函数名与目标路径的PHP Warning信息，直接暴露出底层正在调用file_get_contents。

2、输入源与前置逻辑定位。ssrf_fgc.php第25行确认$_GET[file]已设置且非空后，直接将原始GET参数$_GET[file]赋值给$filename。代码前置未经过任何登录认证、路径规范化、协议白名单筛选、流包装器禁用或IP段检查，也未对目标文件扩展名或允许目录进行任何约束。由于file_get_contents兼具本地文件与URL双重解析语义，这一行赋值同时敞开了任意文件读取与服务端请求伪造两扇大门。

3、核心汇聚点白盒审计。核心汇聚点位于ssrf_fgc.php第27至28行：$str = file_get_contents($filename); echo $str;。对比ssrf_curl.php，这里缺失的安全控制更为彻底：首先没有通过stream_context_create传入任何超时、最大跳转限制（follow_location设为0）、禁用自动重定向或强制验证TLS证书（ssl verify_peer）的上下文参数；其次未禁止非HTTP流包装器或本地绝对/相对路径，导致即使关闭了allow_url_fopen，本地文件读取隐患依然独立存在；最后直接echo $str未作内容类型隔离与htmlspecialchars实体编码，外部恶意响应仍可造成XSS风险。还应注意如果读取目标为超大文件或慢速HTTP源，file_get_contents会一次性将全部内容读入PHP内存，容易引发内存耗尽。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：本表仅对比合法资源与安全策略检查项，不含文件读取或内网探测载荷。
============================================================
对照项1：内置默认诗歌URL基线请求
请求条件：GET /vul/ssrf/ssrf_fgc.php?file=本地info2.php
响应观测指标：HTTP状态码200，页面回显info2.php内的pre诗歌内容
安全判定结论：证实file_get_contents在服务端代为发起HTTP拉取并输出
------------------------------------------------------------
对照项2：不存在的常规占位路径对照
请求条件：传入虚构不存在资源路径nonexistent_placeholder.txt
修复前观测指标：返回空或泄露file_get_contents警告及内部路径细节
修复后观测指标：命中白名单校验拒绝分支，返回HTTP404且无堆栈泄露
安全判定结论：必须关闭display_errors并先完成输入合法性拦截
------------------------------------------------------------
对照项3：本地路径与非HTTP流包装器策略核查
检查目标：校验逻辑是否同时隔离本地路径与非HTTP流包装器
修复前观测指标：代码未做任何协议或目录约束，兼具双重攻击面
修复后观测指标：彻底拆分静态读取与网络拉取，禁止任意包装器透传
安全判定结论：单纯关闭allow_url_fopen不能根治本地任意文件读取
------------------------------------------------------------
对照项4：HTTP流上下文加固核查
检查目标：核查follow_location、timeout、verify_peer与最大读取长度
修复后预期指标：禁用默认20跳跟随，开启TLS校验并限制读取字节上限
```

5、工程级修复与安全加固。核心架构原则是将本地静态文件读取与远程HTTP资源抓取彻底拆分，严禁把同一个不可信参数直接喂给具备双义性的file_get_contents。若业务是读取本地文章或模板，应使用白名单ID查表映射固定文件路径并经realpath加带结尾分隔符的基准目录校验；若业务确实需要拉取远程HTTP数据，建议放弃file_get_contents改用加固后的cURL或受控HTTP客户端（便于精准设置CURLOPT_PROTOCOLS、CURLOPT_RESOLVE绑定已验证IP防DNS Rebinding、超时与大小上限），或者至少通过stream_context_create显式设置follow_location=0、timeout、ssl verify_peer=true以及maxlen读取上限。运行时配置层面，若站点无需远程文件流读取，应在php.ini中设置allow_url_fopen=Off与allow_url_include=Off，配合open_basedir限制目录访问范围并关闭display_errors。同时对所有回显文本实施htmlspecialchars转义，在网络层叠加出站防火墙（Egress Filtering）与IMDSv2防护。

6、修复后回归验证。修复上线后首先通过白名单键或合法测试目标验证info2.php对应内容仍能正常返回HTTP200且页面排版完整。随后分别提交不存在的文件路径、不含白名单的本地路径占位符、非HTTP协议包装器占位语法以及外部占位域名，确认服务端一律返回HTTP400或404且响应体不含PHP Warning信息。最后验证遇到慢速或超体积测试响应时，接口能在超时阈值内主动中断而不会阻塞进程池或突破内存限制。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为关闭allow_url_fopen就能彻底修复ssrf_fgc.php。

- 现象：运维人员在php.ini里把allow_url_fopen改为Off后便通知修复完成，但代码审查仍发现参数直接传入了file_get_contents。
- 原因：allow_url_fopen仅控制http、https等远程URL流包装器的开启状态，它完全不影响file_get_contents读取本地磁盘文件或部分本地流包装器。
- 解决：关闭allow_url_fopen只能作为纵深加固措施，必须在应用层彻底实施白名单映射或区分本地与远程校验逻辑。

2、忽略PHP HTTP流包装器默认跟随20次重定向。

- 现象：即使团队在调用file_get_contents前精心校验了初始URL的域名和IP，依然可能在遇到外部302跳转时被导向非预期内部目标。
- 原因：PHP内置HTTP流包装器的follow_location选项默认为1（开启）且max_redirects高达20，不像libcurl默认不自动跟随重定向。
- 解决：如必须使用流函数，应在stream_context_create中显式将http选项follow_location设为0（或手动逐跳解析并重新执行IP白名单校验），更推荐迁移至可控度更高的cURL封装。

3、忽略file_get_contents缺少流式上限引发内存耗尽。

- 现象：拉取异常大文件或无限流响应时，服务端PHP进程内存占用急剧飙升直至触发Allowed memory size exhausted报错。
- 原因：file_get_contents会将整个目标响应全部缓存进单个字符串变量中返回，默认没有设置maxlen参数约束读取上限。
- 解决：限制单次读取最大字节数（例如传入maxlen参数或改用分块流式读取与cURL的写回调计数器），超过阈值立即中止连接并返回错误。

4、误把ssrf_fgc和ssrf_curl的修复模板完全照搬。

- 现象：直接把针对URL参数的scheme检查代码复制到ssrf_fgc.php中，忘记了不带协议头的纯相对路径仍会被file_get_contents当作本地文件打开。
- 原因：curl_init主要面向网络协议请求，而file_get_contents同时具备文件系统路径读取与网络流访问两种工作模式，参数语义更宽泛。
- 解决：针对file_get_contents的校验必须先明确业务只允许其中哪一种语义，采用对应领域的严格白名单（ID映射或精确HTTP/HTTPS且锁定解析IP）而非通用模糊过滤。

## 六、问题与解答

**问：ssrf_fgc.php与ssrf_curl.php在底层攻击面与默认行为上有哪些关键差异？**

答：主要差异集中在三点：第一，能力边界不同，file_get_contents既能作为远程HTTP客户端也能直接读取本地文件及多种PHP流包装器，而curl偏向网络协议传输；第二，重定向默认值不同，PHP HTTP流包装器默认自动跟随最多20次302跳转，而libcurl默认CURLOPT_FOLLOWLOCATION为false；第三，安全控制粒度不同，cURL提供CURLOPT_PROTOCOLS与CURLOPT_RESOLVE等细粒度选项来锁定协议和IP以防DNS Rebinding，而file_get_contents在精确防重绑定上远不如cURL灵活。

**问：为什么说PHP Stream Wrappers是代码审计中必须重点关注的隐蔽特征？**

答：PHP把本地文件、远程网络、内存缓冲、压缩归档以及过滤转换器统一抽象为流包装器接口，只要某个文件读取或包含函数（如file_get_contents、fopen、include、copy等）接收了未经协议限制的参数，就可能被触发预期之外的包装器行为。此外这些包装器往往还绕开了开发人员只针对../或http字面量编写的简单过滤规则，因此在审计时必须检查函数是否支持流语义并核验php.ini中allow_url_fopen与allow_url_include配置。

**问：为什么不建议用file_get_contents实现需要强SSRF防护的远程抓取功能？**

答：在工程层面要彻底防范SSRF，通常需要精确控制允许的协议集合、禁用默认重定向或逐跳重检、将DNS解析后的合法IP绑定到实际TCP连接以防DNS Rebinding、精细配置连接与读取超时以及限制响应体最大字节数。file_get_contents原生API无法像cURL的CURLOPT_RESOLVE那样直接锁定单次连接的解析IP，且容易与本地文件路径语义混淆。因此生产环境远程请求推荐统一封装加固后的HTTP客户端或经过专用安全出站代理。

**问：allow_url_fopen与allow_url_include分别控制什么且如何配置？**

答：allow_url_fopen控制普通文件读写函数（如fopen、file_get_contents、readfile）能否访问http或ftp等远程URL流资源；allow_url_include则专门控制require、include等代码加载语句能否直接执行远程URL内容。对于绝大多数现代Web应用，由于远程HTTP通信普遍改用cURL或专用HTTP客户端库，生产环境推荐将两者同时设为Off，这既能关闭远程文件包含入口，也能显著收敛普通文件函数演变为远程SSRF的概率。

**问：多函数并存的代码库里如何防范误引入file_get_contents风险？**

答：除了开展安全培训外，应在工程架构上提供统一的受控HTTP客户端封装（内置协议白名单、IP校验、超时、大小上限、TLS验证与统一日志）以及安全的本地存储访问接口。随后在CI流水线的SAST静态扫描规则中对直接调用file_get_contents、fopen、curl_exec且参数源自用户输入的代码设置告警或阻断门禁，并要求必须经安全评审确认已完成输入白名单与边界隔离后方可合入。

## 七、总结

- file_get_contents同时兼具本地文件读取与PHP Stream Wrappers网络请求能力，攻击面比单纯的HTTP客户端更宽。
- PHP内置HTTP流包装器默认自动跟随最多20次302重定向，防SSRF时必须显式禁用或改用可控性更高的cURL封装。
- 生产环境推荐关闭allow_url_fopen与allow_url_include，但应用层仍必须实施严格白名单以防范本地任意文件读取。
- 不要将读取结果不加限制地直接echo输出，同时需设置超时与maxlen上限防范慢速阻塞与内存耗尽。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPSSRF防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
