---
layout: post
title: Upload-Labs第20关save_name用户可控路径与pathinfo审计Writeup
date: "2026-12-23 16:00:00 +0800"
categories: [CTF, Upload-Labs, Web]
tags: [upload-lab, file-upload, save-name, pathinfo, path-traversal, web]
---

## 一、学习环境

- 靶机：Upload-Labs第20关save_name用户可控路径与pathinfo审计（目录：`Pass-20/index.php`）
- 地址：本地phpStudy环境upload-labs靶场（`D:\phpstudy_pro\WWW\upload-labs\Pass-20`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、VS Code代码审计

## 二、题目信息

- 平台：Upload-Labs
- 题型：Web，文件上传第20关
- 请求方式与参数：POST（multipart/form-data），核心参数为`upload_file`（上传文件字段）、`save_name`（用户可控保存路径字段）与`submit`（触发标志）
- 核心关注点：`$_POST["save_name"]`直接参与`UPLOAD_PATH . "/" . $file_name`拼接与`pathinfo()`黑名单校验
- 考点：用户可控保存路径风险、`pathinfo()`与文件系统归一化差异、黑名单过滤遗漏与注释掉的净化逻辑

## 三、解题思路

在业务开发里，不少系统为了满足自定义文件名或分组保存需求，会通过表单字段把保存名称交由前端回传。Pass-20真实源码`Pass-20/index.php`正演示了这一反模式：除了上传文件本身，表单还包含一个文本框`save_name`（默认值`upload-19.jpg`）。更值得审计人员警觉的是，源码第13至20行被整体注释掉了一段包含`trim()`、`deldot()`、`strtolower()`与`str_ireplace`的防护代码，而实际生效的只有未经任何净化的`$_POST["save_name"]`、`pathinfo()`提取以及不区分大小写的黑名单比对。

收到POST请求后，源码先判断`UPLOAD_PATH`目录是否存在，然后定义了包含26种后缀的黑名单数组`$deny_ext`（覆盖常见PHP、JSP、ASP及`htaccess`等）。第22行直接读取未过滤的`$file_name = $_POST["save_name"]`，第23行调用`$file_ext = pathinfo($file_name, PATHINFO_EXTENSION)`提取扩展名。随后第25行检查`$file_ext`是否未命中`$deny_ext`黑名单——此处既没有将`$file_ext`转为小写，也没有调用已引入的`common.php`中的`deldot()`函数。一旦未命中黑名单，第27行直接执行字符串拼接`$img_path = UPLOAD_PATH . "/" . $file_name`并调用`move_uploaded_file($temp_file, $img_path)`，使客户端对最终磁盘路径与扩展名同时拥有极高控制权。

面对可控路径参数的文件上传接口，白盒审计应同步覆盖“路径安全”与“类型安全”两条链路。第一，检查是否存在类似第13至20行的被注释安全代码，识别版本迭代或排错时误删防护逻辑的痕迹。第二，对比`pathinfo()`解析规则与底层操作系统（Windows/Linux）路径归一化语义的差异，例如大小写敏感性、末尾点号、尾部斜杠、空白字符及备用数据流等行为不一致风险。第三，检查`$file_name`是否经过`basename()`和`realpath()`前缀约束，评估目录穿越写入非预期目录的可能。第四，审查黑名单遗漏项（如`php7`、`phar`、`phtm`、`user.ini`等）及缺少MIME与内容检查的风险。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Pass-20/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /upload-labs/Pass-20/index.php HTTP/1.1
Host: 192.168.216.129
Content-Type: multipart/form-data; boundary=----WebKitFormBoundaryPass20
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Connection: close

------WebKitFormBoundaryPass20
Content-Disposition: form-data; name="upload_file"; filename="sample.jpg"
Content-Type: image/jpeg

[binary JPEG image content]
------WebKitFormBoundaryPass20
Content-Disposition: form-data; name="save_name"

upload-19.jpg
------WebKitFormBoundaryPass20
Content-Disposition: form-data; name="submit"

上传
------WebKitFormBoundaryPass20--
```

保持默认`save_name`为`upload-19.jpg`提交合规图片时，`pathinfo()`提取扩展名`jpg`，不在`$deny_ext`黑名单内，服务端直接以`../upload/upload-19.jpg`写入目标目录并在页面回显。若将`save_name`设为黑名单内的常见小写后缀（例如`test.php`），第25行命中黑名单并提示`禁止保存为该类型文件`。同时可以观察到第1行虽然`include "../common.php"`，但页面真正运行的逻辑从未调用其中的`deldot()`，且前端默认文件名仍遗留着`upload-19.jpg`的历史命名。

2、输入源与前置逻辑定位。`helper.php`明确指出`本pass的取文件名通过$_POST来获取`。追踪`$file_name`的完整来源可以看到：从HTTP表单体进入`$_POST["save_name"]`后，代码没有检查`isset()`、`is_string()`、空值或长度上限，也没有剔除路径分隔符（`/`与`\`）、父目录引用序列或不可见控制字符。如果用户传入数组类型参数，`pathinfo()`与字符串拼接在PHP中还会引发类型告警或异常行为，在`error_reporting(0)`掩盖下难以定位。更关键的是，代码完全忽略了上传文件本身`$_FILES["upload_file"]`的`error`码、真实MIME类型和文件体积，使得校验对象与实际落盘内容彻底脱节。

3、核心汇聚点白盒审计。第22至28行的汇聚逻辑集中暴露了四类高危缺陷。第一是解析语义差异：`pathinfo($file_name, PATHINFO_EXTENSION)`仅对输入字符串最后一个点号之后的部分做词法提取，它既不执行大小写归一化，也不了解Windows文件系统对末尾点号、尾部空格与备用数据流的自动规范化规则，更不会折叠特殊的路径尾部片段。因此“检查函数看到的扩展名”与“操作系统最终保存的文件名”并不一致。第二是黑名单天然脆弱：26项黑名单遗漏了`php7`、`phtm`、`phar`、`.user.ini`等敏感后缀，且由于缺少`strtolower()`，在大小写不敏感的文件系统上直接失效。第三是路径遍历与任意覆盖风险：第27行直接执行`UPLOAD_PATH . "/" . $file_name`，未使用`basename()`且未校验目标目录边界，也未防同名覆盖，可能造成非预期目录写入甚至覆盖既有静态资源或配置文件。第四是被注释的防护代码：第13至20行提示曾尝试修补，但最终未上线且即便恢复也仍属脆弱的黑名单修补思路。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[源码差异] 被注释的净化块对阵实际生效代码
  被注释部分 (L13-L20): trim -> deldot -> pathinfo -> strtolower -> 剔除::$DATA -> trim
  实际生效   (L22-L23): 直接读取$_POST["save_name"]->直接调用pathinfo()
  审计结论            : 即使取消注释，黑名单与可控路径拼接仍无法满足纵深防御要求

[解析差异矩阵] pathinfo()词法提取对阵文件系统真实行为（概念级）
  差异类型1（大小写不一致） : pathinfo保留原大小写，黑名单为全小写，OS可能大小写不敏感
  差异类型2（尾部特殊字符） : 末尾点号或空白使pathinfo返回空扩展名，OS落盘时可能自动裁剪
  差异类型3（路径片段差异） : 含目录分隔符与相对引用时，拼接路径可能跳出UPLOAD_PATH边界
  差异类型4（特殊流与别名） : Windows备用数据流语义与pathinfo字符串切分不一致
  差异类型5（黑名单缺漏）   : 缺少php7/phtm/phar/.user.ini等现代或配置型危险扩展名

[核心安全原则]
  错误模式 : 信任客户端save_name -> 黑名单过滤 -> 字符串拼接路径
  安全模式 : 服务端生成随机ID -> 固定白名单映射扩展名 -> 校验realpath边界 -> 私有存储
```

5、工程级修复与安全加固。针对可控路径参数的彻底修复应当遵循CWE-22路径遍历防护与CWE-434文件上传防护双标准。第一，彻底停止使用用户输入的`save_name`参与任何物理文件路径拼接；如果业务确实需要展示用户自定义标题，仅将其脱敏后存入数据库字段，与真实磁盘文件名完全解耦。第二，废弃`$deny_ext`黑名单，改为服务端严格白名单（仅允许业务所需如`jpg`、`png`、`gif`），先通过`strtolower()`规范化并结合`finfo_file()`真实MIME检测与图像重编码核验文件内容。第三，物理文件名统一由`bin2hex(random_bytes(16))`加白名单映射后缀生成；若存在任何子目录分类需求，必须使用硬编码枚举映射并经`realpath()`断言最终路径严格以合法基础目录加分隔符开头。第四，将文件保存于Web根目录之外，删除冗余的注释代码并关闭生产环境对未知配置文件后缀的解析能力。

6、修复后回归验证。修复验证需覆盖路径边界、扩展名策略与错误处理三个层面。第一，确认修改`save_name`为任意特殊值（含路径分隔符、相对引用、大写后缀或末尾空白）都不会影响服务端实际生成的物理路径与随机文件名，文件始终严格落于目标隔离目录内。第二，核验非白名单格式（包括黑名单外的新兴或配置型后缀）及非图像内容均被准确拦截，且日志记录脱敏后的请求特征。第三，确认上传合规图片时业务展示名称可安全读取但物理存储无路径穿越和同名覆盖风险。第四，检查代码仓库已清理被注释的废弃安全代码，避免误导后续维护人员，且目标存储目录已禁用脚本执行。本文基于本地upload-labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为引入了common.php就默认启用了路径净化。

- 现象：顶部看到`include "../common.php"`与完整过滤代码，粗看误以为已经防御了末尾点号。
- 原因：第13至20行的净化逻辑实际上被多行注释包裹，`deldot()`在整页中从未被执行。
- 解决：审计时务必区分有效执行路径与死代码或注释块，清理历史废弃代码并做真实边界测试。

2、混淆pathinfo词法解析与文件系统路径归一化。

- 现象：代码拦截了常见危险后缀，但特殊组合依然可能绕过黑名单判定并正常写入磁盘。
- 原因：`pathinfo()`只按字符规则切分扩展名，无法预测操作系统对大小写、尾点、空格或特殊路径段的归一化行为。
- 解决：不再依赖用户可控文件名做安全决策，改为服务端白名单映射与随机物理命名。

3、只关注文件扩展名却漏审save_name目录穿越。

- 现象：集中精力补全黑名单列表，却忽略了`UPLOAD_PATH . "/" . $file_name`没有调用`basename()`。
- 原因：直接拼接未校验的POST参数允许相对路径引用改变最终写入目录，形成任意目录写入与覆盖风险。
- 解决：强制隔离展示名与物理路径，确需校验目录时使用`realpath()`做严格根目录前缀断言。

4、将默认黑名单扩展名等同于完整危险清单。

- 现象：列出了二十余项后缀仍难以保证覆盖特定服务器版本或配置型文件。
- 原因：黑名单机制天然存在遗漏，例如不同PHP版本支持的别名后缀以及目录级配置文件。
- 解决：严格遵循OWASP推荐，全面改用最小白名单并结合服务器侧禁用动态脚本执行。

## 六、问题与解答

**问：为什么将文件保存名称save_name交给客户端控制非常危险？**

答：当服务端直接用客户端提供的`save_name`拼接目标路径时，风险会从单一的文件类型绕过迅速升级为双重风险：既可能通过扩展名解析差异突破过滤规则，也可能利用目录分隔符与父目录引用跳出预期的上传目录，造成任意目录写入或关键文件覆盖。工程上正确的做法是把“展示给用户看的逻辑名称”保存在数据库中，而磁盘上的物理路径完全由服务端随机生成。

**问：Pass-20就算取消第13至20行的注释是否就安全了？**

答：即使取消注释，这段代码仍然存在明显不足。第一，它依旧基于容易遗漏的黑名单`$deny_ext`，未覆盖`php7`、`phar`或`.user.ini`等特殊后缀；第二，注释块里完全没有`basename()`与`realpath()`边界校验，无法阻断相对路径穿越写入其他目录；第三，过滤顺序本身（先`deldot`再`pathinfo`最后`trim`）仍可能因为字符交错或特殊路径尾部形态导致解析与落盘行为不一致；第四，它完全缺少内容级检测。

**问：pathinfo函数与move_uploaded_file之间为什么会出现语义差异？**

答：`pathinfo()`是纯字符串处理函数，只关心内存中的字符分布，例如最后一个点号之后是否还有文本以及是否出现目录分隔符。而`move_uploaded_file()`最终会调用底层操作系统文件系统API完成文件创建，不同操作系统对大小写、尾部点号、尾部空格、特殊设备名与备用数据流都有各自的隐式归一化规则。一旦安全校验和实际落地各自解释同一字符串，就会产生被利用的逻辑缝隙。

**问：黑名单过滤为什么无法防住目录级配置文件带来的间接影响？**

答：即使黑名单封禁了常见脚本后缀，若忽略了服务器解析配置文件（例如某些环境中被遗漏的`.user.ini`或特定容器配置），只要允许将配置文件写入可访问目录，就可能间接改变同目录下后续正常请求的解析行为或环境参数。这再次证明了两点原则：其一，上传接口绝不能依赖黑名单枚举；其二，上传目录本身必须与代码执行目录彻底物理分离并关闭动态配置覆盖。

**问：若业务确实需要支持用户自选分类子目录应如何安全实现？**

答：切忌直接把前端提交的目录名拼入文件系统路径。应该在服务端维护一张硬编码的允许分类映射表（例如键为`avatar`、`receipt`等固定标识，值为受控物理子目录），仅接受精确匹配白名单键的请求。生成目标路径后，再调用`realpath()`获取规范化绝对路径并严格校验其是否以基础存储目录加目录分隔符为前缀，同时确保最终文件名仍由服务端高熵随机生成。

## 七、总结

- 永远不要将客户端回传的`save_name`直接用于文件系统路径拼接，展示名与物理路径必须解耦。
- 审计源码时要警惕被注释掉的安全块与从未调用的公共函数（如`common.php`中的`deldot()`）。
- `pathinfo()`词法结果与底层OS路径归一化存在天然差异，黑名单过滤无法弥合这一鸿沟。
- 以最小白名单、真实内容验证、高熵随机名、`realpath()`前缀校验与独立存储目录构成完整防线。

参考资料：[Upload-Labs官方项目](https://github.com/c0ny1/upload-labs)、[OWASP路径遍历防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Path_Traversal_Prevention_Cheat_Sheet.html)
