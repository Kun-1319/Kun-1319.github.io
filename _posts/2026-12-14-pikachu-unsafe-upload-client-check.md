---
layout: post
title: Pikachu文件上传客户端校验Writeup
date: "2026-12-14 10:40:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, file-upload, client-check, web]
---

## 一、学习环境

- 靶机：Pikachu文件上传客户端校验（路由：`vul/unsafeupload/clientcheck.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，文件上传客户端校验
- 请求方式与参数：POST，核心参数为uploadfile、submit
- 核心关注点：仅依赖前端JS检查扩展名且后端move_uploaded_file直存原名
- 考点：前端校验可绕过本质、multipart报文结构、upload_client实现缺陷与存储隔离防御

## 三、解题思路

该关卡是一个用于上传头像或图片的表单页面，提示用户“这里只允许上传图片o”。表单使用POST方法与`multipart/form-data`编码向`vul/unsafeupload/clientcheck.php`提交数据，包含文件域`uploadfile`与提交按钮`submit`。用户在浏览器中选中文件时，输入控件绑定的`onchange`事件会立刻调用前端JavaScript函数`checkFileExt`提取扩展名并比对图片白名单。然而服务端引入辅助函数`upload_client`后并未对文件扩展名、MIME类型、内容或体积进行任何二次验证，直接将上传文件按原文件名保存至网站可见目录`uploads/`并回显完整保存路径。

客户端校验之所以无法充当安全防线，根本原因在于HTTP交互的信任边界完全位于服务端。浏览器中的JavaScript代码运行在用户完全可控的终端环境中，既可以在DevTools内临时移除事件监听或修改白名单数组，也可以通过代理工具直接向服务端发送绕过页面逻辑的`multipart/form-data`请求。一旦服务端放弃独立校验，直接信任`$_FILES[$key]["name"]`原文件名并调用`move_uploaded_file`将其写入Web可解析目录，攻击者上传的任意非图片文件便会原样落盘并直接暴露给Web服务器解释器。再加上目录创建权限设为宽松的`0777`以及响应直接回显存储路径，风险被进一步放大。

首先在浏览器打开DevTools查看页面源码与`checkFileExt`函数逻辑，同时选择一张正常PNG图片完成基线上传，在Burp Proxy中捕获完整的`multipart/form-data`请求报文与分片边界。随后追踪后端PHP代码至`inc/uploadfunction.php`中的`upload_client`函数，核对错误码检查、目录权限、重命名策略、路径回显与`is_uploaded_file`校验是否缺失。接着在受控环境中对比合规扩展名与非图片扩展名的纯无害文本文件在前端拦截与服务端直接接收上的差异，证实信任边界失守位置。最后依据服务端白名单校验、随机重命名、内容识别与存储目录执行隔离原则完成加固与回归验证。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/unsafeupload/clientcheck.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /pikachu/vul/unsafeupload/clientcheck.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Accept-Encoding: gzip
Content-Type: multipart/form-data; boundary=----PikachuBoundaryBaseline
Content-Length: 318
Origin: http://192.168.216.129
Referer: http://192.168.216.129/pikachu/vul/unsafeupload/clientcheck.php
Cookie: PHPSESSID=baseline_session_id
Connection: close

------PikachuBoundaryBaseline
Content-Disposition: form-data; name="uploadfile"; filename="sample.png"
Content-Type: image/png

PNG_BINARY_PLACEHOLDER
------PikachuBoundaryBaseline
Content-Disposition: form-data; name="submit"

开始上传
------PikachuBoundaryBaseline--
```

在Burp Repeater发送包含合法图片元数据的基线上传报文后，服务端返回HTTP 200状态码，页面渲染“文件上传成功”与“文件保存的路径为：uploads/sample.png”。浏览器DevTools中若在页面选择非jpg、png、gif扩展名的文件，则会在发起网络请求之前立即弹出警告框并执行`location.reload(true)`刷新页面；如果直接经Burp发送同样的文件名，则会观察到服务端直接接收并返回保存路径。

2、输入源与前置逻辑定位。前端`clientcheck.php`第56行在文件输入框绑定了`onchange="checkFileExt(this.value)"`事件，第72至94行的函数取`lastIndexOf(".")`之后的子串并与数组`jpg`、`png`、`gif`做区分大小写的严格比较，若不匹配则弹窗并强制刷新页面。服务端第18至27行在`isset($_POST["submit"])`成立时调用`inc/uploadfunction.php`中的`upload_client`（参数为`uploadfile`与`uploads`），注意第23行将`$upload["new_path"]`直接拼进HTML回显，主动暴露了文件在站点下的相对访问路径。

3、核心汇聚点白盒审计。进入`inc/uploadfunction.php`第3至41行的`upload_client`函数可以看到，后端仅判断`$_FILES[$key]["error"]`是否等于0（覆盖错误码1、2、3、4、6、7），完全没有校验扩展名、MIME类型、真实文件内容、大小上限以及`is_uploaded_file`。第23至28行若保存目录不存在则调用`mkdir`并赋予过宽的`0777`权限，第31行直接执行`move_uploaded_file`将`$_FILES[$key]["tmp_name"]`按原文件名拼接到`$save_path`末尾落盘。这种做法不仅会导致任意扩展名文件上传并可能被Web容器解析，还会带来同名文件覆盖以及特殊文件名路径畸变风险。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：浏览器端选择合法图片（`sample.png`）
预期通道：前端`checkFileExt`通过并发起POST上传
响应观测指标：HTTP 200；返回“文件上传成功”并直接回显`uploads/sample.png`
安全判定结论：正常业务路径畅通，但存在路径信息泄露与原名覆盖问题

对照项2：浏览器端选择非图片扩展名的无害文本文件（`note.txt`）
预期通道：前端`onchange`事件拦截
响应观测指标：无HTTP请求发出；浏览器弹出“上传的文件不符合要求，请重新选择”并刷新页面
安全判定结论：仅证明前端交互校验生效，未体现服务端安全能力

对照项3：服务端直连对照（跳过前端直接发送`filename="note.txt"`的无害文本分片）
预期通道：测试服务端`upload_client`是否具备独立校验
响应观测指标：HTTP 200；服务端毫无拦截直接落盘并返回`uploads/note.txt`
安全判定结论：证实后端完全缺乏扩展名、MIME与内容校验，前端校验可被彻底绕过

对照项4：加固前后对比结论（后端白名单加内容重编码加非执行隔离存储）
预期通道：无论是否绕过前端，服务端均独立执行严格核验
响应观测指标：非白名单无害文本文件被服务端直接拒绝，合法图片经重命名后存至非Web执行隔离域
安全判定结论：彻底消除客户端校验绕过引发的文件上传隐患
```

5、工程级修复与安全加固。文件上传防护必须建立在服务端零信任与纵深隔离之上。在应用代码层，应彻底把前端校验降级为纯粹的用户体验提示，在服务端严格执行`is_uploaded_file`检查、扩展名小写白名单（如仅限`jpg`、`jpeg`、`png`）、文件大小上限、基于`finfo`魔数的内容识别以及GD或Imagick像素级重编码；同时丢弃用户原文件名，使用密码学安全随机串（如`bin2hex(random_bytes(16))`）生成新文件名并禁止向响应回显物理路径。在存储与Web容器层，优先把上传文件存入独立对象存储（如S3或OSS）或Web根目录之外的非公开目录，通过带权限校验的代理接口读取并附带`X-Content-Type-Options: nosniff`；若必须置于本地站点目录，务必在Nginx或Apache配置中彻底禁用上传目录的PHP等脚本解析能力，并将目录权限收敛为最小可写权限（如`0750`）。

6、修复后回归验证。加固后应在Burp Repeater中直接绕过前端开展回归测试：先确认合法PNG或JPEG图片能够通过上传且服务端返回抽象文件ID而非真实目录路径；随后直接提交扩展名为`txt`或其他非白名单的无害文本分片、大写变形扩展名以及超大文件，确认服务端均稳定拒绝且目标目录无新增残留文件。最后核对Web服务器配置，确认即便目录内存在非图片文本文件也绝不会交由PHP引擎执行。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、前端扩展名校验区分大小写造成正常图片误拦。

- 现象：用户上传手机拍摄的合法照片（例如扩展名为大写的`IMG.JPG`）时，竟然直接弹出“上传的文件不符合要求”并刷新清空表单。
- 原因：源码第75行的数组只列出了小写`jpg`、`png`、`gif`，第78行截取扩展名后未调用`toLowerCase()`，严格等于判断会把大写扩展名全部误判为非法。
- 解决：前后端扩展名比对前都应统一执行小写规范化，并在服务端补充`jpeg`等常见合法别名以避免正常用户上传失败。

2、在Burp中修改multipart正文后忘记更新Content-Length。

- 现象：手工调整`boundary`内容或增加测试文本后在非自动更新工具中重放，服务端一直返回空`$_FILES`或错误码3（部分上传）。
- 原因：`multipart/form-data`依赖精确的字节长度和成对的`--boundary--`结束标志，正文截断会导致PHP无法完整解析上传分片。
- 解决：使用Burp Repeater时确认已开启自动更新`Content-Length`选项，并在修改请求体时保留每个分片之间必需的空行与结尾双连字符。

3、忽略mkdir的0777权限与目录umask差异风险。

- 现象：审计时只关注扩展名问题，忽略了`upload_client`创建的`uploads/`目录在共享主机上可能具备全局可读可写可执行权限。
- 原因：源码第24行直接传入`0777`模式，若操作系统`umask`较宽松，其他低权限本地用户也可能向上传目录写入或替换文件。
- 解决：上传目录权限应收敛为仅Web服务所属用户组可写（例如`0750`或`0755`），并把上传目录从代码目录树中彻底剥离。

4、误以为不回显上传路径就能彻底消除安全风险。

- 现象：修复时仅删除了页面上打印`$upload["new_path"]`的语句，却保留了原文件名落盘且未增加服务端校验和执行隔离。
- 原因：隐藏路径只增加了猜测成本（Security by Obscurity），当攻击者提交常见固定文件名或借助其他信息泄露点定位路径时，风险依然完整存在。
- 解决：必须将移除路径回显与服务端严格校验、随机重命名及禁用脚本解析同步实施，不可用隐蔽性替代真实防护。

## 六、问题与解答

**问：既然前端校验很容易被绕过，为什么实际工程里还经常保留前端检查？**

答：前端校验的正确定位是优化用户体验与降低无效带宽消耗，例如在用户误选几十MB的视频或错误文档时立刻给予友好提示，避免等待漫长上传后才被服务端拒绝。但前端检查永远不能替代服务端安全防线，开发规范中必须明确两者分工：前端管交互体验，后端管信任边界。

**问：为什么上传文件必须丢弃客户端提供的原始文件名并重新命名？**

答：客户端提交的`filename`属于完全不可信字符串，可能包含路径分隔符、特殊控制字符、超长Unicode、双扩展名混淆或与已有业务文件重名导致数据覆盖，甚至可能泄露用户的本地隐私命名习惯。服务端统一改用密码学安全随机串作为存储名，需要展示原名时单独经清理和编码存入数据库元数据，能一次消除多项隐患。

**问：为什么在上传流程中还要显式调用`is_uploaded_file`进行判断？**

答：该函数用于确认指定临时文件路径确实是通过合法HTTP POST上传机制写入服务器临时目录的，防止后续逻辑在出现变量污染或代码重构缺陷时被诱导操作服务器上的其他本地敏感文件。虽然`move_uploaded_file`本身内部也包含类似检查，但前置调用能让校验语义更加清晰明确且更早失败。

**问：在Nginx环境中如何从容器层面彻底阻断上传目录的脚本执行风险？**

答：应当针对上传静态目录配置专门的`location`规则，在匹配到脚本扩展名（如`php`、`phtml`等）时直接返回`403`或`404`，绝不将其转发给`fastcgi_pass`。更理想的方式是将静态上传文件部署到完全未安装脚本解释器的独立静态域名或对象存储服务，从架构上同时隔绝脚本执行与同源Cookie窃取风险。

**问：PHP中`$_FILES`返回错误码1和错误码2分别代表哪类常见配置问题？**

答：错误码1（`UPLOAD_ERR_INI_SIZE`）表示文件大小超过了`php.ini`中`upload_max_filesize`限制；错误码2（`UPLOAD_ERR_FORM_SIZE`）表示超过了HTML表单隐藏字段`MAX_FILE_SIZE`的建议值。排查大文件上传失败时还需同时核对`post_max_size`以及Web服务器层的`client_max_body_size`上限，避免请求在到达PHP之前就被网关拦截。

## 七、总结

- 所有前端JavaScript扩展名校验均只属于交互体验提示，服务端必须独立执行完整的零信任校验链路。
- `upload_client`直接信任`$_FILES`原文件名并以`0777`权限写入可访问目录，同时暴露保存路径，是典型的反面教材。
- 完整的文件上传纵深防御包含白名单扩展名、内容魔数识别、图像重编码、安全随机重命名与禁用目录脚本解析。
- 将上传文件隔离至独立静态域名或对象存储，并附带`X-Content-Type-Options: nosniff`，可同时消除脚本解析与跨站渲染风险。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
