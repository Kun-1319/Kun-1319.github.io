---
layout: post
title: Upload-Labs第02关服务端MIME类型校验Writeup
date: "2026-12-04 16:20:00 +0800"
categories: [CTF, Upload-Labs, Web]
tags: [upload-lab, file-upload, mime-type, content-type, server-validation, web]
---

## 一、学习环境

- 靶机：Upload-Labs第02关服务端MIME类型校验（目录：`Pass-02/index.php`）
- 地址：本地phpStudy环境upload-labs靶场（`D:\phpstudy_pro\WWW\upload-labs\Pass-02`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools、VS Code

## 二、题目信息

- 平台：Upload-Labs
- 题型：Web，文件上传第02关
- 请求方式与参数：POST，核心参数为upload_file与submit
- 核心关注点：仅校验$_FILES中的type字段后直接调用move_uploaded_file落盘
- 考点：HTTP请求头Content-Type伪造风险、$_FILES数组来源信任边界、服务端真实内容检测、MIME与扩展名协同校验

## 三、解题思路

相比上一关完全依赖浏览器脚本，开发者往往会尝试在服务端引入文件类型判断，最常见的初阶误区便是直接读取PHP超全局数组$_FILES中的type键作为安全依据。然而该值并非由服务端扫描文件二进制内容生成，而是原样取自HTTP请求multipart分段里的Content-Type请求头。Upload-Labs第02关围绕这一典型开发误区展开，展示为何仅检查客户端声明的MIME类型依然无法阻断非法文件落盘。

本关在HTML表单上仍保留了onsubmit调用checkFile函数的属性，但Pass-02/index.php页面内部并未定义任何JavaScript函数，因此浏览器侧不会执行类型拦截。服务端收到提交后先确认UPLOAD_PATH目录存在，再使用逻辑或连接三个全等条件，判断$_FILES["upload_file"]["type"]是否等于image/jpeg、image/png或image/gif。一旦通过该条件判断，代码立即将原始文件名拼接到../upload路径后并调用move_uploaded_file保存，整个过程既不校对扩展名后缀，也不解析文件真实字节结构，同时保留客户端提交的原始名称。

审查此类接口应重点区分客户端声明元数据与服务端推导特征的信任层级。首先在源码中定位对$_FILES子项type的引用，核查是否存在未配合扩展名白名单和内容魔数校验的单一判断分支。其次核对表单标签遗留的事件绑定是否真正存在对应脚本实现，避免因前端属性残留误判执行流程。最后使用Burp Repeater固定文件内容与目标字段，仅调整multipart分段头中的Content-Type值并观测服务端响应差异，以此验证该防御是否完全建立在不可信报文头之上。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Pass-02/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /upload-labs/Pass-02/index.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8
Accept-Language: zh-CN,zh;q=0.9
Content-Type: multipart/form-data; boundary=----WebKitFormBoundaryPass02Demo
Content-Length: 314
Connection: close

------WebKitFormBoundaryPass02Demo
Content-Disposition: form-data; name="upload_file"; filename="sample02.png"
Content-Type: image/png

[合法PNG文件头89504E47与无害像素数据占位]
------WebKitFormBoundaryPass02Demo
Content-Disposition: form-data; name="submit"

上传
------WebKitFormBoundaryPass02Demo--
```

在浏览器中提交合法PNG图片时，DevTools控制台会提示checkFile函数未定义或直接忽略返回值，随后浏览器仍正常发出multipart POST请求。Burp抓包可见upload_file分段头中的Content-Type由浏览器根据本地扩展名自动填充为image/png，服务端校验通过并返回HTTP状态码200，页面img标签成功引用../upload/sample02.png并完成预览展示。

2、输入源与前置逻辑定位。本关输入入口仍为multipart表单中的upload_file文件域与submit按钮，数据进入Pass-02/index.php后经过config.php初始化并判断isset($_POST["submit"])。关键信任值$_FILES["upload_file"]["type"]由PHP在解析HTTP请求体时从对应part的Content-Type头部原样提取，整个过程中没有任何基于tmp_name文件的二进制特征读取。此外源码第35行虽然保留了onsubmit="return checkFile()"，但本文件与footer.php均未引入对应函数定义，属于模板复用留下的冗余标记。

3、核心汇聚点白盒审计。汇聚点逻辑位于Pass-02/index.php第10行至第13行，条件语句仅比对image/jpeg、image/png、image/gif三种字面量，未对字符串做大小写或参数截断处理，也完全未提取或检查$_FILES["upload_file"]["name"]的扩展名。由于判断依据完全源自外部可控请求头，攻击者或测试人员可以轻松让声明头与实际文件内容及扩展名脱节。更严重的是，服务端在放行后未对文件进行随机重命名，直接以UPLOAD_PATH拼接原始文件名执行move_uploaded_file，并缺乏对目标目录的脚本解析限制。同时需要注意show_code.php第10行遗漏了分号，属于静态展示代码的排版笔误。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项A：合法PNG图片及匹配MIME头
输入特征：PNG后缀搭配image/png分段头与合法图像二进制
响应观测：HTTP状态码200，响应页面正常输出img预览节点
安全判定：业务主流程通畅，但校验维度单一且未重命名文件

对照项B：纯文本占位文件搭配原始text/plain头
输入特征：无害文本扩展名与浏览器默认填充的text/plain请求头
响应观测：HTTP状态码200，页面提示文件类型不正确请重新上传
安全判定：常规浏览器直传被拦截，说明服务端确有头部字段判断

对照项C：受控占位内容搭配图片MIME头
输入特征：非图片后缀无害文本但手动声明Content-Type为image/png
响应观测：HTTP状态码200，服务端放行并按原始文件名完成落盘
安全判定：证实$_FILES的type字段完全可伪造，无法提供安全保障

对照项D：合法JPEG文件携带charset扩展参数头
输入特征：合法图像但分段头带额外参数或大写字符变体
响应观测：因采用全等字符串比较，页面返回类型不正确提示
安全判定：严格字面量匹配既不安全也不健壮，应改为服务端探测
```

5、工程级修复与安全加固。修复方案必须彻底抛弃将$_FILES["upload_file"]["type"]当作唯一判据的做法，转而由服务端基于临时文件真实内容独立判断格式。具体应使用finfo_open(FILEINFO_MIME_TYPE)结合finfo_file读取tmp_name的魔数特征，并配合getimagesize或GD、Imagick等图像处理库执行完整解码与重新编码输出。与此同时，应叠加严格的扩展名白名单校验确保后缀与检测到的真实MIME严格对应，使用随机标识符重新命名文件，并将上传资源存放于禁止脚本解析的隔离存储服务或非Web根目录中。

6、修复后回归验证。修复部署后应执行三组验证用例：第一组上传标准PNG、JPEG与GIF图片并确认预览及重命名正常；第二组在保持非图片文件内容不变的前提下将请求头改为image/png，验证finfo检测与白名单能稳定拒绝且不生成磁盘文件；第三组提交合法图片但故意修改为非白名单扩展名，确认扩展名与内容双校验逻辑均能拦截并记录安全审计日志。本文基于本地upload-labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误信PHP官方文档示例将type当作安全字段。

- 现象：不少初学者看到$_FILES数组中自带type键就认为PHP底层已做过文件签名识别，在审计或开发中直接用它过滤危险上传。
- 原因：PHP为了降低解析开销，在接收multipart/form-data报文时直接拷贝请求分段里的Content-Type字符串写入type字段，完全不会打开临时文件检测真实格式。
- 解决：在代码评审中凡看到仅校验$_FILES["file"]["type"]的逻辑一律标记为不可信输入缺陷，统一替换为服务端finfo检测、魔数核验与图像重编码组合方案。

2、修改了外层请求头却漏改分段内的Content-Type。

- 现象：在Burp Repeater对照测试时误将最上方HTTP主请求头里的multipart/form-data改成image/png，结果PHP直接无法解析表单并导致upload_file为空。
- 原因：最顶层请求头声明的是整个HTTP请求体的编码格式与boundary分隔符，决定单个上传文件MIME字段的是boundary内部的局部Content-Type头。
- 解决：构造诊断报文时务必保持外层multipart/form-data及boundary完整不变，仅在包含name="upload_file"的那个数据分段内调整局部头信息进行变量对照。

3、因HTML残留onsubmit属性误判存在前端校验。

- 现象：查看浏览器审查元素时发现form标签写着onsubmit="return checkFile()"，误以为第02关同时包含前端脚本与服务端MIME双重限制。
- 原因：靶场作者复用Pass-01表单模板时删掉了底部script标签但未清理form属性，导致运行时抛出函数未定义异常或跳过前端检查直接提交。
- 解决：判断页面是否真实执行客户端校验应以浏览器控制台日志、源码脚本引用以及是否发出网络请求为综合依据，不要仅凭单个HTML属性下结论。

4、发现show_code.php缺少分号误以为无法运行。

- 现象：阅读点击查看源码显示的PHP片段时发现第10行末尾没有分号，怀疑本地环境是否存在语法解析报错或代码版本不一致。
- 原因：Pass-02/show_code.php只是供前端Prism高亮展示的静态HTML文本文件，并非Web服务真实执行的业务脚本，真实Pass-02/index.php第12行语法完全正常。
- 解决：排查代码语法与运行行为时必须打开真实路由对应的index.php文件逐行核对，不要直接在show_code.php上推断运行结果。

## 六、问题与解答

**问：服务端获取的$_FILES数组里各字段哪些相对可信哪些完全不可信？**

答：在PHP文件上传机制中，tmp_name路径与error状态码由服务端解析器生成，size反映实际接收的字节长度，这些字段通常具备较高的可信度。相反，name原始文件名与type MIME类型直接来自客户端HTTP报文头，完全可以被任意篡改或伪造，绝不能直接用于路径拼接、安全准入判断或数据库信任存储，必须经过服务端重新校验与标准化替换。

**问：仅把判断方式换成finfo_file检测真实MIME是否就足够安全了？**

答：仅依靠finfo_file比检查请求头安全得多，但仍不足以独立承担全部防护责任。因为魔数特征匹配只关注文件开头或局部签名字节，无法保证整个文件内容不存在混合结构，而且若服务端未对最终保存的文件扩展名做白名单限制，非法后缀仍可能被Web服务器按脚本解析。完整防线应当让扩展名白名单、finfo内容识别、图像重编码与隔离存储共同生效。

**问：为什么Pass-02源码中对image/jpg这种非标准写法不会放行？**

答：因为标准MIME注册表中JPEG图片规范名称为image/jpeg，而Pass-02/index.php第10行只精确枚举了image/jpeg、image/png和image/gif三种字符串。虽然早期部分浏览器在特定环境下可能发送image/pjpeg或image/jpg，但在严谨的安全实现中同样不应随意放宽头部枚举，而应基于服务端对文件真实内容解码后的格式结果统一分配标准后缀。

**问：开发阶段如何正确结合扩展名与Content-Type做安全映射管理？**

答：推荐的做法是在服务端维护一份静态强绑定映射表，例如image/png只允许对应点png、image/jpeg只允许对应点jpg。当用户上传文件后，先校验原始扩展名是否在白名单内，再用finfo和图像解码器验证真实类型，随后由映射表强制决定保存时使用的扩展名并配合随机UUID生成全新路径。这样即使客户端上报异常元数据，也无法破坏服务端的文件类型一致性。

**问：浏览器在下载用户上传文件时应该配置哪些安全响应头降低风险？**

答：对于非页面内联展示的上传资源，应统一返回Content-Disposition: attachment以提示浏览器按附件下载而非直接渲染，并始终附带X-Content-Type-Options: nosniff防止浏览器基于内容嗅探强行将其当作HTML或脚本执行。同时应依据服务端确认的真实文件类型输出准确的Content-Type，并尽可能将资源部署在独立无Cookie的静态域名上避免同源风险。

## 七、总结

- HTTP分段头中的Content-Type属于客户端可控输入，不能作为服务端安全准入依据。
- 白盒审计应区分PHP解析器生成的字段与直接源自报文头的不可信字段。
- 表单残留的事件绑定属性需结合控制台与真实源码确认是否实际生效。
- 可靠的上传校验应同时满足扩展名白名单、finfo真实检测、重编码与隔离存放。

参考资料：[Upload-Labs官方项目](https://github.com/c0ny1/upload-labs)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
