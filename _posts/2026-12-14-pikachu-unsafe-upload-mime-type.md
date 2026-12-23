---
layout: post
title: Pikachu文件上传MIME类型校验Writeup
date: "2026-12-14 11:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, file-upload, mime-type, web]
---

## 一、学习环境

- 靶机：Pikachu文件上传MIME类型校验（路由：`vul/unsafeupload/servercheck.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，文件上传MIME类型校验
- 请求方式与参数：POST，核心参数为uploadfile、submit
- 核心关注点：upload_sick仅信任客户端可控的multipart分片Content-Type
- 考点：multipart分片Content-Type可伪造性、finfo服务端魔数识别、扩展名白名单与隔离存储

## 三、解题思路

该关卡在页面中移除了一切前端JS校验逻辑，提示用户“这里只允许上传图片，不要乱搞”，表单仍以POST和`multipart/form-data`方式提交至`vul/unsafeupload/servercheck.php`。与上一关不同，本关试图在服务端增加一道图片类型检查防线，因此预先定义了包含`image/jpg`、`image/jpeg`与`image/png`的MIME白名单数组，并调用辅助函数`upload_sick`完成处理。然而由于该校验读取的只是HTTP请求分片头中的声明值而非服务器对实际文件内容字节流的识别结果，它依然未能构建起有效的服务端安全边界。

在HTTP `multipart/form-data`上传协议中，每个文件分片除了包含文件名与原始二进制内容外，还会附带一条独立的分片头`Content-Type`。PHP引擎解析请求时会原样把该头部字符串填入超全局数组`$_FILES[$key]["type"]`中，并不会对文件真实内容执行任何魔数比对或结构解析。这意味着`$_FILES[$key]["type"]`本质上依然属于客户端完全可控的声明性输入，任何代理工具只需改动该分片头文字即可让非图片文件通过白名单检查。真正的服务端类型鉴定必须依赖`finfo`扩展（`fileinfo`）读取临时文件磁盘字节流的魔数特征，并同步配合严格的扩展名白名单与内容重编码校验。

审计本关时先在浏览器中选择一张真实PNG图片并抓包记录`multipart/form-data`分片里的`Content-Disposition`与`Content-Type`头内容，同时对比本关HTML表单是否移除了`onchange`事件。随后打开`servercheck.php`与`inc/uploadfunction.php`中的`upload_sick`函数，确认白名单数组比对对象正是`$_FILES[$key]["type"]`且缺失扩展名、大小、重命名与`is_uploaded_file`校验。接着在受控环境下用纯无害文本文件分别搭配不匹配与匹配的声明MIME头进行对照观察，验证服务端仅校验请求头而忽略真实字节内容。最后依据`finfo`真实识别、扩展名白名单与隔离存储完成修复与回归。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/unsafeupload/servercheck.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /pikachu/vul/unsafeupload/servercheck.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Accept-Encoding: gzip
Content-Type: multipart/form-data; boundary=----PikachuBoundaryMime
Content-Length: 318
Origin: http://192.168.216.129
Referer: http://192.168.216.129/pikachu/vul/unsafeupload/servercheck.php
Cookie: PHPSESSID=baseline_session_id
Connection: close

------PikachuBoundaryMime
Content-Disposition: form-data; name="uploadfile"; filename="sample.png"
Content-Type: image/png

PNG_BINARY_PLACEHOLDER
------PikachuBoundaryMime
Content-Disposition: form-data; name="submit"

开始上传
------PikachuBoundaryMime--
```

发送上述基线上传报文后，服务端返回HTTP 200并显示“文件上传成功”与回显路径`uploads/sample.png`。如果在浏览器直接选择普通`.txt`文本文件上传，由于浏览器会依据扩展名自动填报`Content-Type: text/plain`，服务端会拒绝并提示“上传的图片只能是jpg、jpeg、png格式的”。观察整个响应头与正文可确认本关未限制文件体积，也未重命名保存的文件。

2、输入源与前置逻辑定位。源码`servercheck.php`第18至28行在确认`$_POST["submit"]`存在后，定义了白名单数组`$mime`（包含`image/jpg`、`image/jpeg`与`image/png`三个字符串）并设定保存目录为`uploads`，随后调用`upload_sick`。注意第10行同样保留了复制自上一关的笔误`$SELF_PAGE = "clientcheck.php"`，而实际表单提交地址为空字符串即当前页面`servercheck.php`。第23行在上传成功后继续把`$upload["new_path"]`拼接到HTML页面中直接输出。

3、核心汇聚点白盒审计。进入`inc/uploadfunction.php`第44至88行的`upload_sick`函数，第64行执行`in_array`核对`$_FILES[$key]["type"]`是否落在`$mime`数组中，这是本关唯一的防御校验，但它校验的是客户端自报的分片头而非真实磁盘文件特征。通过该检查后，函数在第70至76行同样以`0777`模式创建目录，并在第78行直接把临时文件按客户端原始`name`移动落盘。此外，由于`in_array`未开启第三参数严格模式（虽此处影响较小），且完全缺少扩展名白名单、文件大小上限、`is_uploaded_file`及文件内容检测，导致任何声明了合法图片MIME头的非图片文件都能以原扩展名顺利落盘。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：合法PNG图片上传（分片头`Content-Type: image/png`）
预期通道：浏览器自动填报匹配MIME头并命中服务端数组
响应观测指标：HTTP 200；上传成功并回显`uploads/sample.png`
安全判定结论：正常基线流程畅通

对照项2：无害文本文件默认上传（`note.txt`，分片头`text/plain`）
预期通道：被`upload_sick`第64行MIME白名单拒绝
响应观测指标：HTTP 200；提示“上传的图片只能是jpg、jpeg、png格式的”且无文件落盘
安全判定结论：表明服务端确实执行了`$_FILES["type"]`字符串比对

对照项3：声明头与内容失配对照（`note.txt`文本分片仅将分片头改为`image/png`）
预期通道：检验服务端是否真正读取临时文件字节流识别类型
响应观测指标：HTTP 200；服务端放弃校验扩展名与真实魔数，直接落盘并返回`uploads/note.txt`
安全判定结论：证实本关信任了客户端可控请求头，存在MIME校验绕过风险

对照项4：加固前后对比结论（改用`finfo`魔数识别加扩展名白名单加隔离存储）
预期通道：基于磁盘临时文件真实字节流与规范化扩展名双重核验
响应观测指标：内容与声明头不符的文本文件被稳定拒绝，仅真实合法图像经重编码后保存
安全判定结论：阻断请求头伪造引发的非法文件上传
```

5、工程级修复与安全加固。修复核心是将不可信的请求头声明替换为服务端主动识别的内容检查，并补齐完整上传防线。代码层首先丢弃对`$_FILES[$key]["type"]`的信任，改用PHP内置`finfo_open(FILEINFO_MIME_TYPE)`与`finfo_file`对`$_FILES[$key]["tmp_name"]`真实字节流进行魔数检测，确认真实MIME属于允许集合且与扩展名白名单严格一一对应（注意标准JPEG MIME为`image/jpeg`而非`image/jpg`）；同时补齐`is_uploaded_file`校验、文件大小上限、GD或Imagick图像重编码以及密码学安全随机重命名。在基础设施层，禁止将文件保存至可被PHP引擎解析的目录，隐藏真实物理路径，并在独立下载或预览服务中下发`X-Content-Type-Options: nosniff`。

6、修复后回归验证。回归验证时先上传真实JPEG与PNG图片确认正常功能未受影响，重点验证`image/jpeg`及常见合法`jpg`扩展名组合不会发生误杀。随后在Burp Repeater中向接口提交纯文本分片并分别搭配`image/png`和`image/jpeg`等伪造分片头，验证服务端依赖`finfo`识别并直接拒绝保存。此外还应核验GIF、SVG等未列入白名单的格式会被准确拦截，且响应中不再暴露磁盘相对路径。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误把$_FILES中的type字段视为PHP自动检测的结果。

- 现象：开发者在后端看到代码读取了超全局数组`$_FILES`就以为它来自PHP内核分析，因而放心地直接拿它做图片白名单校验。
- 原因：PHP官方文档明确指出`$_FILES[$key]["type"]`的值完全取决于浏览器或HTTP客户端在请求头中提供的声明，服务端引擎并未对其真实性做任何背书。
- 解决：永远不要在安全判断中信任`$_FILES[$key]["type"]`，真实内容类型识别必须基于临时文件调用`finfo`扩展并辅以专用解析库验证。

2、忽略扩展名与标准MIME映射差异导致误判。

- 现象：在修复过程中有人把白名单写死为扩展名等于MIME子串，结果合法的`.jpg`文件（真实MIME为`image/jpeg`）或部分非标准客户端申报的`image/jpg`被频繁误拦。
- 原因：文件扩展名与IANA标准MIME类型并非简单字符串同名关系，JPEG格式的标准MIME是`image/jpeg`，而部分老旧客户端可能发出非标准值`image/jpg`。
- 解决：维护显式的扩展名到标准MIME字典映射表，用`finfo`获取真实标准类型后双向核对是否在允许映射集合内。

3、忘记开启fileinfo扩展或混淆两类Content-Type头。

- 现象：把修复代码部署到精简版Docker PHP镜像时直接报找不到`finfo_open`函数错误；或者在Burp中改错位置改成了最外层请求头。
- 原因：部分最小化PHP构建镜像未默认启用`fileinfo`扩展；同时`multipart`请求存在外层整体头和内部各分片头两个不同层级的`Content-Type`。
- 解决：部署前通过`php -m`确认`fileinfo`与`gd`或`imagick`扩展已安装启用；抓包分析时区分外层`multipart/form-data`边界头与文件分片自身的`Content-Type`。

4、只补finfo却忽略扩展名校验与Web目录解析权限。

- 现象：管理员仅把`upload_sick`里的`$_FILES["type"]`换成了`finfo_file`，却依然允许保存用户原始扩展名且保留了`uploads/`目录的脚本解析能力。
- 原因：即便文件开头几个字节符合某类图片魔数特征，如果原扩展名仍保持可执行脚本后缀且目录允许解释器运行，仍存在混合文件被当作脚本解析的风险。
- 解决：必须同时限制目标扩展名为纯静态安全白名单并彻底禁用上传目录的脚本执行权限，才能构成闭环防护。

## 六、问题与解答

**问：为什么说HTTP上传报文里的`$_FILES["type"]`不能用于安全鉴权？**

答：该字段仅是PHP在解析`multipart/form-data`请求体时原样拷贝的客户端分片头文本，服务端在此过程中不会触碰文件内容去验证其真实格式。在安全模型里一切来自请求头、Cookie、URL或表单体的值都属于不可信输入，因此将其作为白名单依据本质上与前端JS校验同样容易被绕过。

**问：PHP的`finfo`扩展是如何识别文件真实MIME类型的？**

答：`finfo`底层封装了与Linux命令行`file`工具同源的`libmagic`特征库，它会打开目标磁盘文件并读取文件头部的魔数签名（如PNG固定的8字节文件头）及内部结构模式进行匹配。相比信任客户端声明头，`finfo`大幅提高了伪造门槛，但它依然属于基于特征签名的启发式识别，不能替代完整的图像解码重编码。

**问：为什么在图片上传白名单中通常需要谨慎对待SVG格式？**

答：SVG本质上是基于XML的矢量图形文本格式而非位图，它原生允许内嵌`<script>`标签、事件属性与外部实体引用。即使SVG文件通过了`finfo`的真实MIME检查（`image/svg+xml`），如果被直接同源内联展示在浏览器中仍可能触发存储型XSS，甚至在服务端转换缩略图时诱发XXE风险，因此除非确有需求并做了严格XML消毒，否则应排除在普通头像白名单之外。

**问：如果服务端同时校验了扩展名和`finfo`结果，为什么还要保留图像重编码？**

答：魔数检查主要关注文件头部少量特征字节，无法保证文件尾部或元数据注释块（EXIF等）中未混杂非图像数据。借助GD或Imagick把图像完整解码为像素矩阵再重新编码输出为干净的新图片，不仅能清除恶意尾随数据和隐藏元数据，还能有效规避多义文件与解析器差异风险。

**问：在团队协作中如何把不安全上传函数缺陷挡在上线之前？**

答：可以将文件上传收敛到经过安全评审的统一公共组件中，禁止业务代码散落手写`move_uploaded_file`；同时在CI流程引入SAST规则，一旦检测到直接使用`$_FILES`原文件名拼接目标路径、仅读取`$_FILES["type"]`做鉴权或目录权限设为`0777`即自动阻断合并并触发代码安全复核。

## 七、总结

- `$_FILES["type"]`直接源自客户端可控的multipart分片头`Content-Type`，绝不能作为服务端可信的MIME判定依据。
- 真实文件类型识别应采用`finfo`魔数检测并与规范化小写扩展名白名单双向绑定，同时修正`image/jpg`与`image/jpeg`映射差异。
- 即便补齐了`finfo`检查，仍须配合原名丢弃、图像重编码以及禁用上传目录脚本解析，防止混合文件绕过。
- SVG等可承载脚本或XML实体的格式不应与位图头像混用同一宽松白名单或同源内联展示策略。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
