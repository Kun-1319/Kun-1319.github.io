---
layout: post
title: Upload-Labs第17关GD二次渲染机制与残余风险审计Writeup
date: "2026-12-21 16:20:00 +0800"
categories: [CTF, Upload-Labs, Web]
tags: [upload-lab, file-upload, gd-library, image-rerender, toctou, web]
---

## 一、学习环境

- 靶机：Upload-Labs第17关GD二次渲染机制与残余风险审计（目录：`Pass-17/index.php`）
- 地址：本地phpStudy环境upload-labs靶场（`D:\phpstudy_pro\WWW\upload-labs\Pass-17`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、VS Code代码审计

## 二、题目信息

- 平台：Upload-Labs
- 题型：Web，文件上传第17关
- 请求方式与参数：POST（multipart/form-data），核心参数为`upload_file`（上传文件字段）与`submit`（表单提交触发标志）
- 核心关注点：`move_uploaded_file()`前置落地、`imagecreatefromjpeg/png/gif()`解码、`imagejpeg/png/gif()`重绘与`srand(time())`命名
- 考点：二次渲染防护原理、前置落地临时窗口、弱随机种子命名与图像重编码残余风险

## 三、解题思路

Pass-15和Pass-16仅停留在文件头部签名检查，未能清除图像主体之外的附加内容。Pass-17引入了工业界常见的纵深防护思路——二次渲染（Re-rendering），利用PHP的GD图像库读取用户上传的图片并重新生成一份新文件输出。从本地源码`Pass-17/index.php`可以看到，代码对JPG、PNG、GIF分别编写了三套结构相似的处理分支。不过细读源码就会发现，这套实现虽然能销毁大多数未经解析的尾部数据，但在文件落地顺序、随机数生成、错误清理以及图像格式残余特征保留等方面仍存在明显工程缺陷。

提交表单后，程序先读取原始文件名`$filename`、客户端声明类型`$filetype`以及临时路径`$tmpname`。随后通过`basename($filename)`拼接目标路径`$target_path`，并以`substr(strrchr($filename,"."),1)`截取区分大小写的扩展名`$fileext`。程序分别检查`(jpg && image/jpeg)`、`(png && image/png)`与`(gif && image/gif)`三个分支。命中后，代码并没有直接对临时文件进行解码，而是先调用`move_uploaded_file($tmpname,$target_path)`把未经检验的原始文件写入Web可访问的`../upload`目录，再调用`imagecreatefromjpeg/png/gif($target_path)`尝试解析。若解析失败则`@unlink($target_path)`删除。若解析成功则调用`srand(time())`与`strval(rand())`生成新文件名，通过`imagejpeg/png/gif($im,$img_path)`写出二次渲染后的图片，最后删除原始文件`$target_path`。

审计二次渲染逻辑时必须超越“用了GD就安全”的直觉，重点审查四个维度。第一是执行顺序与TOCTOU窗口，核查原始文件是否在解码前就落入了Web可访问目录，以及删除操作前是否存在异常中断导致文件滞留的可能。第二是前置校验强度，查看扩展名是否忽略大小写归一化、是否过度依赖客户端可控MIME头。第三是重编码后的残余风险与资源安全，理解不同图像格式在重渲染过程中可能保留结构化数据块或调色板特征，同时检查是否缺少像素尺寸上限与`imagedestroy($im)`资源释放。第四是随机命名安全性与伴生缺陷，评估`srand(time())`可预测性及`include.php`带来的叠加风险。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Pass-17/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /upload-labs/Pass-17/index.php HTTP/1.1
Host: 192.168.216.129
Content-Type: multipart/form-data; boundary=----WebKitFormBoundaryPass17
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Connection: close

------WebKitFormBoundaryPass17
Content-Disposition: form-data; name="upload_file"; filename="photo.jpg"
Content-Type: image/jpeg

[binary JPEG image content]
------WebKitFormBoundaryPass17
Content-Disposition: form-data; name="submit"

上传
------WebKitFormBoundaryPass17--
```

上传合规小写`.jpg`且请求头为`image/jpeg`的图片后，服务端先将其移至`../upload/photo.jpg`，由`imagecreatefromjpeg()`解码成功，再写出形如`../upload/12345.jpg`的新图片并删除原文件，页面仅返回渲染后的`$img_path`。若上传大写后缀`.JPG`或MIME头不为严格匹配值，程序直接落入第87行分支并提示`只允许上传后缀为.jpg|.png|.gif的图片文件`。若上传伪造了后缀和MIME头但无法被GD解析的文本文件，`imagecreatefrom*()`返回`false`，触发`@unlink($target_path)`清理并返回非对应格式图片提示。

2、输入源与前置逻辑定位。代码第10至17行存在两处典型的数据源卫生问题：其一，`$filetype`直接取自客户端HTTP请求头，可被任意修改，无法构成有效约束。其二，`$fileext`使用`substr(strrchr($filename,"."),1)`截取且未执行`strtolower()`，既对大小写过于死板，也在文件名不包含点号时引发异常截取结果。第14行虽然使用了`basename($filename)`阻断了目录穿越字符，但紧接着在第21、43、66行就把未经内容验证的原始文件移动到了公开目录`UPLOAD_PATH`，这导致原始文件名与原始字节会短暂暴露于Web根目录下。此外，三个分支高度重复，维护成本高，且都缺少`$_FILES["upload_file"]["error"]`判断和图片尺寸限制。

3、核心汇聚点白盒审计。深入审计第21至81行可定位四类真实缺陷。第一是落地顺序倒置（TOCTOU隐患）：在解码成功或失败之前，原始文件`$target_path`已经被写入`../upload/`目录，若进程因内存耗尽（如超大像素图片触发GD解压炸弹）、超时或崩溃中断，`@unlink($target_path)`将不会执行，未净化文件会永久滞留。第二是弱随机种子命名：三个分支均使用`srand(time())`配合`strval(rand())`，同一秒内上传的文件名完全可预测甚至相互覆盖，直接破坏文件隔离性。第三是二次渲染残余风险：GD库重绘能够消除大部分简单附加文本，但在GIF、PNG、JPEG等复杂编码规范下，部分合法结构段、压缩流区域或调色板字节仍可能在重编码前后保持稳定，若后续存在文件包含入口（如根目录`include.php`），不能排除残余内容被滥用的可能（此处仅作原理说明，不展开具体构造步骤）。第四是资源未释放与静默删档：代码未调用`imagedestroy($im)`释放GD内存资源，且使用`@`抑制`unlink()`错误，掩盖清理失败风险。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[对照矩阵1] Pass-17三条分支核心流程审计
  分支1 (jpg + image/jpeg) : move -> imagecreatefromjpeg -> srand(time)+rand -> imagejpeg -> @unlink
  分支2 (png + image/png)  : move -> imagecreatefrompng  -> srand(time)+rand -> imagepng  -> @unlink
  分支3 (gif + image/gif)  : move -> imagecreatefromgif  -> srand(time)+rand -> imagegif  -> @unlink
  共性缺陷                 : 前置落地公开目录+客户端MIME信任+弱随机种子+缺imagedestroy

[对照矩阵2] 边界输入与风险特征分析
Case A: 正常合规JPG / PNG / GIF文件
  处理路径 : 临时写入原文件 -> GD解码重编码 -> 输出新文件 -> 删除原文件
  文件状态 : 仅保留重绘后新图片，大多数注释与尾随字节被丢弃

Case B: 仅修改后缀与MIME的非图片文件
  处理路径 : 先短暂写入UPLOAD_PATH -> GD解码返回false -> @unlink删除
  残留风险 : 在move与unlink之间存在极短的TOCTOU访问窗口

Case C: 大写扩展名（如.JPG）或无点号文件名
  处理路径 : strrchr未做strtolower归一化，未命中三个if分支
  实际处置 : 误拒正常图片或引发异常截取

Case D: 极高分辨率合法图片（像素炸弹场景）
  处理路径 : 未检查getimagesize宽高上限便直接调用imagecreatefrom*
  残留风险 : 可能耗尽PHP内存导致进程中止，原文件跳过@unlink滞留在公开目录

Case E: 重渲染格式结构残余特征（概念级）
  核心结论 : 重编码可显著抬高风险门槛，但非绝对消除所有格式稳定字节
  防御前提 : 仍需禁用上传目录脚本解析、修复include.php并移出Web根目录
```

5、工程级修复与安全加固。二次渲染的工程级正确实现必须重构整个处理管道。首先，绝不能先把待检测文件移入Web可访问目录，应当直接从PHP受保护的临时路径`$_FILES["upload_file"]["tmp_name"]`或隔离的私有暂存目录进行解析与校验，从根本上消灭公开目录的TOCTOU窗口。其次，在调用GD解码前先通过`getimagesize()`校验像素宽高与总像素上限（例如不超过4000x4000），防范解压炸弹引发内存溢出，并改用`finfo_file()`检测真实MIME类型而不是客户端请求头。再次，统一合并三条重复分支为单一映射逻辑，显式转换`imagecreatetruecolor()`重新绘制像素画布（对动图按需转静态帧或使用受控沙箱工具处理），并在`finally`块中调用`imagedestroy()`确保资源回收与暂存清理。最后，用`bin2hex(random_bytes(16))`替换`srand(time())`与`rand()`，将净化后的图片存放在独立对象存储或Web根目录外，同时修复根目录`include.php`漏洞。

6、修复后回归验证。回归验证应重点核对四个安全指标。第一，验证正常JPG、PNG、GIF（含常见大小写扩展名）均可直接在临时目录完成重渲染并生成高熵随机名文件，过程中公开上传目录从不出现原始上传文件名。第二，验证伪装成图片的非图像文件在解析失败时立即被拒绝，公开上传目录全程无瞬时落盘记录，且服务端日志留有明确失败原因。第三，使用合法但超高宽高指标的边界测试文件验证内存保护阀值有效生效，进程不崩溃且不遗留临时文件。第四，校验连续同秒并发上传生成的文件名互不重复，且重编码后的输出剥离了EXIF注释与尾部多余测试文本，上传目录禁用一切脚本解释器。本文基于本地upload-labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、先move到公开目录再执行GD解码校验。

- 现象：即便解码失败时会删除文件，非法的原始文件依然会短暂出现在Web可访问路径中。
- 原因：代码将`move_uploaded_file()`置于`imagecreatefrom*()`之前，且异常中断会跳过后续`@unlink()`。
- 解决：始终在系统临时目录或非Web可访问的私有暂存区完成校验与重绘，仅把最终安全产物写入目标存储。

2、使用srand(time())导致重渲染文件名可预测与冲突。

- 现象：同一秒内上传的两张图片可能生成完全相同的文件名并互相覆盖。
- 原因：`time()`仅有秒级精度，重复调用`srand(time())`会重置伪随机序列为同一状态。
- 解决：移除`srand()`调用，改用密码学安全的`random_bytes()`生成128位以上随机十六进制文件名。

3、过度信任GD二次渲染能够完全代替环境隔离。

- 现象：启用二次渲染后直接放松上传目录权限或保留危险文件包含接口。
- 原因：图像压缩与调色板结构本身具有部分稳定保留特性，且未限制像素尺寸还可能引发资源耗尽。
- 解决：结合像素上限校验、画布重绘、无脚本执行权限的独立存储域以及`nosniff`响应头实施纵深防御。

4、忽略@unlink错误抑制与imagedestroy资源泄漏。

- 现象：磁盘空间或内存占用随上传量持续上涨，清理失败却无任何告警信息。
- 原因：`@`操作符吞掉了删除失败告警，代码也未在成功或异常分支释放GD图像资源句柄。
- 解决：去掉错误抑制符并将清理结果记录日志，同时使用`try-finally`确保调用`imagedestroy()`及异常兜底清理。

## 六、问题与解答

**问：为什么Pass-17先调用move_uploaded_file再做GD解析存在隐患？**

答：将原始文件直接移动到Web可访问的`UPLOAD_PATH`目录再调用`imagecreatefrom*()`，相当于在验证完成前就把不可信数据暴露给了外部请求。一方面在移动完成到`@unlink()`执行之间存在时间差，形成了TOCTOU竞争窗口。另一方面如果图片触发PHP内存超限、脚本超时或致命错误，后续的清理语句根本不会被执行，原文件会永久停留在公开目录里。正确做法是在私有临时目录或直接基于PHP临时上传路径完成解码重绘。

**问：GD二次渲染对不同图片格式的净化效果为什么并不完全一致？**

答：因为JPEG、PNG和GIF采用截然不同的压缩算法、数据块与索引调色板机制。GD库在读取像素矩阵并重新编码输出时，会剥离大多数未经解释的尾部字节与普通注释段，但在某些格式特定的数据段、颜色表或熵编码区域中，部分输入字节经过重绘后仍可能以相同或可预测形式保留下来。因此二次渲染应视为显著提高风险门槛的重要环节，而不能替代非执行存储与修复文件包含漏洞等基础防线。

**问：源码中使用srand(time())和rand()生成文件名会带来什么问题？**

答：`time()`的返回值以秒为单位递增，如果在同一秒内发起多次请求，每次执行`srand(time())`都会把伪随机数发生器重置到完全相同的种子，导致`rand()`吐出相同的数值。这不仅让新文件名极易被外部推测枚举，还会引发不同用户之间的文件静默覆盖。PHP7及以上版本建议直接使用`bin2hex(random_bytes(16))`生成不可预测且冲突概率极低的文件名。

**问：为什么在调用imagecreatefrom函数前必须限制图片分辨率？**

答：图像文件在磁盘上的压缩体积可能很小，但解码成位图矩阵后占用的内存按“宽乘高乘通道字节数”急剧膨胀，这种现象常被称为像素炸弹。如果不先用`getimagesize()`检查宽高和总像素上限就直接解码，攻击者或异常大文件只需消耗少量带宽就能打满服务器内存，诱发拒绝服务并导致后续清理逻辑中断。工程上应同时约束字节体积与最大像素尺寸，并配置合理的处理内存与超时阈值。

**问：重构Pass-17时如何消除三个重复的格式判断分支？**

答：源码将JPG、PNG、GIF逻辑复制了三遍，既容易在后续修补时漏改某一分支，也增加了代码审查负担。可以将格式检测结果统一映射到一张配置表，每项定义真实MIME、目标扩展名、解码回调函数与编码回调函数，例如在主流程中通过查表调度，所有输入校验、像素限制、随机命名、异常处理和资源回收均集中在同一条主干上完成，并由`finally`块统一保障临时文件清理。

## 七、总结

- 二次渲染必须直接读取私有暂存文件，严禁在解码验证完成前将原文件落入Web公开目录。
- GD重绘可清除大部分附加内容但仍具格式残余风险，需配合目录隔离与文件包含治理实现纵深防御。
- 废除`srand(time())`弱随机种子，改用`random_bytes()`生成高熵文件名防止预测与并发覆盖。
- 解码前务必限制图像宽高与总像素上限，并用`try-finally`保障`imagedestroy()`与临时文件清理。

参考资料：[Upload-Labs官方项目](https://github.com/c0ny1/upload-labs)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
