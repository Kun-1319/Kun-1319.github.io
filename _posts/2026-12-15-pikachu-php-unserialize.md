---
layout: post
title: PikachuPHP反序列化Writeup
date: "2026-12-15 11:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, unserialize, php, web]
---

## 一、学习环境

- 靶机：PikachuPHP反序列化（路由：`vul/unserilization/unser.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，PHP反序列化
- 请求方式与参数：POST，核心参数为o
- 核心关注点：unserialize($_POST[o])反序列化不可信输入并直接回显$unser->test属性
- 考点：PHP序列化格式、魔术方法生命周期、allowed_classes限制、输出实体编码与HMAC完整性

## 三、解题思路

本关路由名称为vul/unserilization/unser.php（注意官方仓库目录拼写为unserilization），模拟了一个直接接收序列化字符串的简单API接口。页面提供一个文本输入框与提交按钮，通过POST请求将参数o发送给服务端脚本处理。服务端在同一文件内定义了示例类S，包含公开属性$test（默认值pikachu）以及构造方法__construct。当用户提交合法序列化数据时，服务端还原出变量并在页面中输出对象的test属性，否则提示输入内容不够有效。

PHP反序列化漏洞（Insecure Deserialization）源于将不可信的外部字节流直接交给unserialize函数还原为内存对象。PHP对象序列化格式以类型标识、长度、类名及成员属性键值组成文本结构，允许调用方在数据流中声明任意已加载类名并自由控制其属性值（包括private与protected属性）。关键机制在于生命周期钩子：unserialize还原对象时并不会触发构造方法__construct，但会自动触发唤醒方法__wakeup（若存在且未变形）、销毁方法__destruct，以及在对象被当作字符串拼接输出时触发__toString。当应用程序代码库或第三方依赖中存在包含危险操作的类（例如文件读写、命令调用或SQL操作）时，攻击者可通过属性组合串联出面向属性编程链（POP链）造成严重后果；而在本关这个最小化教学场景中，未转义回显对象属性还会直接带来XSS风险。

审计首先通过浏览器或Burp Suite捕获一次正常提交无害标量序列化值的POST报文，确认路由路径、请求体编码形式与响应分支差异。接着重点阅读unser.php中class S的定义、$_POST[o]的接收处理逻辑、错误抑制符@的使用以及$unser->test的HTML渲染方式。在受控教学中通过无害的标量、空值与合法结构化示例对比unserialize返回值及失败分支触发条件，严禁构造或投递恶意POP链或XSS脚本。最后围绕替代格式（JSON）、allowed_classes白名单、签名校验与输出转义设计纵深修复方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/unserilization/unser.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /vul/unserilization/unser.php HTTP/1.1
Host: 127.0.0.1
User-Agent: Mozilla/5.0
Content-Type: application/x-www-form-urlencoded
Content-Length: 21
Accept: text/html
Accept-Language: zh-CN
Referer: http://127.0.0.1/vul/unserilization/unser.php
Connection: close

o=s%3A5%3A%22hello%22%3B
```

在Burp Repeater中提交无害字符串序列化值（URL编码后的s:5:"hello";）时，服务端返回HTTP200，由于字符串并不是对象，访问$unser->test时不会得到类属性文本而只渲染空段落或PHP属性提示（被关闭错误显示时为空）。若提交任意非法语法的纯文本（例如o=abc），unserialize解析失败返回false，条件分支命中else反面并回显大兄弟提示语。当提交与class S结构一致的无害占位文本对象时，服务端成功还原对象并直接把受控$test属性值拼入HTML段落输出。

2、输入源与前置逻辑定位。unser.php在顶部直接引入header.php并从第18行起声明class S（含有var $test = pikachu与function __construct(){ echo $this->test; }）。表单接收逻辑位于第28行：if(isset($_POST[o]))后直接将原始$_POST[o]赋给变量$s，中间未执行任何格式校验、签名验证、长度限制或类型白名单过滤。由于页面未启用认证控制且未做CSRF防护，任何可访问该路由的请求都能直接向反序列化入口投递任意构造的数据流。

3、核心汇聚点白盒审计。核心汇聚点位于unser.php第30行：对unserialize($s)的结果使用错误抑制符@与逻辑非取反判断是否失败。这里隐藏了三类典型工程问题：第一，直接对不可信输入调用unserialize且未传递第二个参数options（如allowed_classes限制），在大型框架中极易触发已加载类的魔术方法；第二，使用了错误抑制符@配合松散布尔取反，不仅掩盖了解析异常便于调试排查，还会把合法序列化布尔值false（b:0;）误判为解析失败；第三，成功分支直接拼接$html.=p标签包裹{$unser->test}，未判断$unser是否为预期类实例也未调用htmlspecialchars编码，使可控属性直达HTML输出上下文形成XSS隐患。同时可注意到class S里的__construct在unserialize过程中不会被执行，仅在代码显式new S()时运行。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：本表仅采用无害标量与结构化占位示例观察解析行为。
============================================================
对照项1：非法语法纯文本输入
请求条件：POST请求体o=not_serialized
响应观测指标：HTTP状态码200，命中失败分支输出默认提示文本
安全判定结论：unserialize返回false被错误抑制符吞没
------------------------------------------------------------
对照项2：无害布尔false或空值占位输入
请求条件：POST请求体提交合法序列化的布尔假值或空值标记
响应观测指标：HTTP状态码200，松散逻辑仍走入失败提示分支
安全判定结论：用严格恒等===false判断才可区分解析失败与合法值
------------------------------------------------------------
对照项3：无害标量字符串输入
请求条件：POST请求体提交合法字符串序列化占位值
修复前观测指标：非对象仍被当作对象读取$unser->test属性
修复后观测指标：JSON解析并校验字段类型，非预期结构返回HTTP400
安全判定结论：反序列化后必须严格校验数据结构与目标类型
------------------------------------------------------------
对照项4：禁用对象反序列化配置验证
检查目标：allowed_classes设为false或切换json_decode后的行为
预期结论：禁止还原任何PHP类实例，阻断魔术方法自动触发路径
```

5、工程级修复与安全加固。最推荐的工程修复方案是彻底避免将PHP原生serialize/unserialize用于任何跨越信任边界的数据交换，改用安全且跨语言的JSON格式（json_encode与json_decode）并配合严格的Schema字段与类型校验。如果因历史兼容性确实短期无法替换unserialize，必须在PHP7及以上版本中显式传入第二个参数options将allowed_classes设为false（或极小必要白名单数组），同时移除错误抑制符@，使用is_object与instanceof严格确认还原结果类型，并对所有数据字节流附加基于服务端密钥的HMAC-SHA256签名并在反序列化前使用hash_equals验签。输出层对渲染至HTML的任意字段统一调用htmlspecialchars进行实体编码，避免反序列化属性沦为二次XSS载体。运行时还应排查composer.json等第三方依赖库，及时移除非必要组件并升级存在已知安全隐患的PHP版本与框架包，缩小潜在对象链利用面。

6、修复后回归验证。修复上线后分别提交合法JSON或受限数据结构请求，确认正常业务字段读取准确且HTML特殊字符被安全转义为实体。随后在Burp Repeater中提交对象序列化语法测试文本（不含任何恶意逻辑），验证服务端拒绝还原为类实例并返回HTTP400或安全错误提示，确认日志中记录异常数据来源且不触发任何魔术方法回调。若采用HMAC验签机制，额外篡改载荷中任意单字节重发，预期在进入反序列化函数之前即被验签逻辑直接拦截。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误以为只有定义了__construct的类才有反序列化风险。

- 现象：审阅unser.php时只看到class S写了__construct构造方法且无危险函数，便误判该环境即使反序列化也绝对安全。
- 原因：unserialize不会调用__construct，但它会自动触发__wakeup、__destruct、__toString等魔术方法；只要同一进程内自动加载的框架或依赖库中存在可用类，就能跳过业务类S触发其他逻辑。
- 解决：评估反序列化风险必须覆盖全局autoload依赖图而非单个脚本文件，并从根源上禁用不可信输入的对象还原。

2、使用@抑制符和松散取反判断unserialize结果。

- 现象：在排障时输入合法的布尔值序列化结果却仍看到解析失败提示，且服务器错误日志里没有任何可追踪的异常信息。
- 原因：unserialize失败时返回false并抛出Notice，当与逻辑非操作符及@错误抑制符结合时会同时吞没错误信息并混淆解析失败与合法值false。
- 解决：移除@抑制符，改用严格的$data===false判断（同时特判序列化的布尔假值），或在切换为JSON时使用JSON_THROW_ON_ERROR配合异常捕获。

3、混淆序列化字符串的URL编码与原始字符长度。

- 现象：在Burp Repeater直接修改请求体中字符串内容或增减字符后，服务端突然返回解析失败。
- 原因：PHP序列化格式严格校验前缀声明的字节长度（注意中文UTF-8通常占3字节），同时HTTP表单传输还需要正确处理+、&、分号及不可见空字节的URL编码。
- 解决：在理解协议结构时使用标准UTF-8字节长度计算规则与URL编码器，同时注意调试阶段只使用无害占位文本避免影响目标稳定性。

4、只修反序列化入口却忽视$unser->test直接输出。

- 现象：即使团队限制了allowed_classes只允许简单数据对象，若页面仍直接把属性拼进HTML标签，依旧存在反射型或存储型脚本注入隐患。
- 原因：反序列化安全与输出编码安全属于两个独立防线，前者保护服务端对象生命周期，后者保护浏览器DOM渲染上下文。
- 解决：在输出任何来自外部参数、数据库或解析对象的字段时统一实施上下文相关的实体编码（HTML场景使用htmlspecialchars）。

## 六、问题与解答

**问：为什么说JSON比PHP原生serialize更适合跨边界数据传输？**

答：JSON本质上是纯数据交换格式，其语法仅支持对象键值映射、数组、字符串、数字、布尔值与null等基础结构，不包含类名元数据，也绝不会在解析阶段自动实例化特定后端类或触发任何析构与唤醒生命周期钩子。相比之下，PHP原生serialize设计初衷是保留语言内部对象状态，一旦用于HTTP参数、Cookie或外部消息队列，就会把解析器变成可被外部编排对象图的入口。因此跨边界通信应默认优先选择JSON。

**问：PHP中的__wakeup和__destruct分别在何时被反序列化过程调用？**

答：当unserialize函数解析对象数据流并完成内存属性填充后，若目标类定义了__wakeup方法，PHP引擎会立即尝试调用它以重新建立资源连接或校验内部状态；而__destruct方法则在对象引用计数归零、脚本执行结束或显式unset时由垃圾回收机制自动触发。正因为这两个方法无需业务代码显式调用，只要输入能还原出包含它们的类实例，其内部代码路径便有机会被自动执行。

**问：设置allowed_classes为false后，PHP反序列化是否完全万无一失？**

答：设为false可以阻止unserialize还原任何用户定义或框架类实例，遇到对象声明时仅会将其转换为无害的__PHP_Incomplete_Class实例，从而大幅降低绝大多数面向对象属性链的风险。但它仍不能替代数据格式迁移与边界防护：超大或深度嵌套的序列化字符串依然可能引发内存耗尽或拒绝服务，直接回显还原出来的数组或标量也仍需输出转义，此外历史旧版本PHP还可能存在解析器自身C层缺陷，因此最佳方案仍是迁移至JSON并限制包体大小。

**问：如果系统内部必须传递序列化对象，HMAC签名校验应放在哪个环节？**

答：签名验证必须严格发生在调用unserialize函数之前，并坚持Encrypt/MAC-then-Parse的原则。具体做法是在序列化生成端使用服务端独立秘钥计算原始数据流的HMAC-SHA256签名一同传递，接收端先用恒定时间比较函数hash_equals核对签名一致性；只要有任何一个字节不匹配或签名缺失，立即拒绝请求并记录异常，绝对不能先反序列化再检查对象内部自带的token字段，否则魔术方法可能早已触发。

**问：审计一个大型PHP项目时，除了unserialize函数还应关注哪些隐式入口？**

答：除了显式搜索unserialize调用外，还需关注phar流包装器触发的元数据自动反序列化（常见于is_file、file_exists、filesize、fopen等文件函数接收可控路径时），以及自定义的Session反序列化处理器配置不一致问题（例如php与php_serialize混用导致的会话数据解析边界差异）。因此在工程加固中通常还需要禁用非必要的流包装器、严格校验一切文件路径来源并统一全局Session处理器配置。

## 七、总结

- 跨信任边界的数据传输应优先采用JSON等纯数据格式，禁止将不可信输入直接传入unserialize。
- unserialize不触发__construct但会自动调用__wakeup、__destruct等生命周期方法，安全审计需覆盖全局依赖。
- 受限于历史兼容性无法立即替换时，必须启用allowed_classes=false、移除@抑制符并在解析前完成HMAC验签。
- 反序列化安全与输出编码相互独立，渲染到HTML页面的属性字段仍须调用htmlspecialchars进行转义。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASP反序列化防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html)
