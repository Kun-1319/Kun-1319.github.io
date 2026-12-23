---
layout: post
title: Upload-Labs第15关getimagesize文件头检测与松散比较审计Writeup
date: "2026-12-20 16:20:00 +0800"
categories: [CTF, Upload-Labs, Web]
tags: [upload-lab, file-upload, getimagesize, magic-bytes, loose-comparison, web]
---

## 一、学习环境

- 靶机：Upload-Labs第15关getimagesize文件头检测与松散比较审计（目录：`Pass-15/index.php`）
- 地址：本地phpStudy环境upload-labs靶场（`D:\phpstudy_pro\WWW\upload-labs\Pass-15`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、VS Code代码审计

## 二、题目信息

- 平台：Upload-Labs
- 题型：Web，文件上传第15关
- 请求方式与参数：POST（multipart/form-data），核心参数为`upload_file`（上传文件字段）与`submit`（表单提交触发标志）
- 核心关注点：`isImage()`函数内的`getimagesize()`、`image_type_to_extension()`及`stripos($types,$ext)>=0`判断分支
- 考点：文件头特征校验局限、PHP松散比较缺陷、`move_uploaded_file()`落地路径拼接与文件包含协同风险

## 三、解题思路

前序关卡已经演示了前端校验、MIME头校验、黑名单过滤与路径截断等单一防线的不足。从Pass-15开始，靶场转向服务端内容识别与生命周期安全视角，试图通过检测上传临时文件的图像元数据来区分合法图片与非图片文件。在本地源码`Pass-15/index.php`中，页面明确提示任务涉及将含附带内容的文件写入上传目录并与根目录`include.php`的文件包含功能配合验证。从防御审计角度看，这一关最值得关注的并不是绕过手法本身，而是开发人员对`getimagesize()`安全边界的误判，以及`stripos()`配合`>=0`松散比较导致的白名单失效。

服务端接收到表单提交后，将临时文件路径`$_FILES["upload_file"]["tmp_name"]`传入自定义函数`isImage()`。函数内部首先定义允许集合`$types = ".jpeg|.png|.gif"`，随后在确认临时文件存在后调用`getimagesize($filename)`获取图像尺寸与类型常量`$info[2]`，再通过`image_type_to_extension($info[2])`将类型编号转换为带点号的扩展名字符串（例如JPEG映射为`.jpeg`、PNG映射为`.png`、GIF映射为`.gif`）。然而第11行采用`stripos($types,$ext)>=0`进行判断，在PHP松散类型语义下，未匹配时返回的`false`会被转换为整数0，使得`false>=0`恒为真。同时，`getimagesize()`本身只读取文件头部签名与元数据段，不会解码完整像素内容，也不会剥离合法头部之外的附加字节，一旦系统存在文件包含缺陷或错误的解析器配置，存储后的文件仍可能带来代码执行风险。

白盒审计应围绕三条主线展开。第一是输入与前置检查，核实`config.php`中`error_reporting(0)`是否屏蔽了函数告警，以及`UPLOAD_PATH`相对路径`../upload`的实际物理位置是否位于Web根目录之下。第二是内容校验语义，逐行核对`getimagesize()`返回值`$info`是否为空或`false`，检查`image_type_to_extension()`返回格式与白名单分隔符是否严格对齐，并识别`stripos()`与`>=0`组合引发的布尔强转缺陷。第三是存储与后续调用链，评估`rand(10, 99).date("YmdHis").$res`的命名可预测性，排查目标目录是否关闭了脚本执行权限，以及根目录`include.php`是否存在未过滤的本地文件包含入口。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Pass-15/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /upload-labs/Pass-15/index.php HTTP/1.1
Host: 192.168.216.129
Content-Type: multipart/form-data; boundary=----WebKitFormBoundaryPass15
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Connection: close

------WebKitFormBoundaryPass15
Content-Disposition: form-data; name="upload_file"; filename="sample.png"
Content-Type: image/png

[binary PNG header and pixel bytes]
------WebKitFormBoundaryPass15
Content-Disposition: form-data; name="submit"

上传
------WebKitFormBoundaryPass15--
```

正常上传合规PNG图片时，服务端`isImage()`从临时文件读取到`IMAGETYPE_PNG`，`image_type_to_extension()`返回`.png`，`stripos()`返回偏移位置6并通过分支。第29行拼接路径`../upload/`、两位随机数、时间戳与`.png`后缀，经`move_uploaded_file()`写入目标目录，页面在`#img`区域渲染`<img src="../upload/...png" width="250px" />`。若上传纯文本文件且不包含有效图像头，`getimagesize()`返回`false`，`$info[2]`为`null`，`image_type_to_extension()`返回`false`，外层对`$res`的否定条件最终拦截并返回`文件未知，上传失败`。

2、输入源与前置逻辑定位。追踪输入源可见，Pass-15并未依赖用户提交的`$_FILES["upload_file"]["name"]`或`$_FILES["upload_file"]["type"]`来决定最终文件扩展名，这一点较黑名单关卡已有明显进步。请求参数首先经过第23行`isset($_POST["submit"])`门控，随后直接取系统临时文件路径`$temp_file = $_FILES["upload_file"]["tmp_name"]`。但代码缺少对`$_FILES["upload_file"]["error"]`错误码的校验，也未判断`is_uploaded_file($temp_file)`及文件大小上限，一旦上传因超限或中断失败，空路径分支会被`error_reporting(0)`掩盖，不利于排障与审计留痕。此外，`helper.php`仅通过`$_GET["action"] == "get_prompt"`输出文字提示，确认本关核心考核函数为`getimagesize()`。

3、核心汇聚点白盒审计。核心逻辑位于`Pass-15/index.php`第6至19行的`isImage()`及第29至30行的落地语句。第9行`getimagesize($filename)`属于结构头探测函数，仅校验常见图像魔数及宽高字段，既不能证明整个文件完全由像素数据组成，也无法发现嵌入在注释段、EXIF元数据或文件尾部的非图像内容。第10行`image_type_to_extension($info[2])`返回带前导点的扩展名，其中JPEG对应`.jpeg`，与任务描述中常见`.jpg`写法存在差异。第11行`stripos($types,$ext)>=0`是典型的PHP类型混淆缺陷，当传入BMP、TIFF等可被`getimagesize()`识别却不在`$types`字符串内的格式时，`stripos()`返回`false`，在松散比较`>=0`下会被判定为真，从而突破预期的三种图片类型范围。第29行直接拼接`$res`作为扩展名，结合第30行`move_uploaded_file()`落地到Web可访问目录，并且`include.php`直接执行`include $_GET["file"]`，形成了存储层与包含层的跨模块风险链。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[对照矩阵1] 输入特征->getimagesize/image_type_to_extension->分支结果
Case A: 合规PNG文件
  getimagesize返回值   : 包含宽高与IMAGETYPE_PNG(3)的数组
  image_type_to_ext    : ".png"
  stripos返回值        : 整数6（满足大于等于0条件）
  实际处置             : 允许保存为随机前缀加.png

Case B: 合规JPEG文件
  getimagesize返回值   : 包含宽高与IMAGETYPE_JPEG(2)的数组
  image_type_to_ext    : ".jpeg"
  stripos返回值        : 整数0（满足大于等于0条件）
  实际处置             : 允许保存为随机前缀加.jpeg

Case C: 非列表图像格式（例如BMP或TIFF）
  getimagesize返回值   : 有效图像数组（非允许的三类）
  image_type_to_ext    : ".bmp" 或 ".tiff"
  stripos返回值        : 布尔型false
  松散比较(false>=0)   : 误判为真（白名单失效）
  实际处置             : 意外通过校验并写入上传目录

Case D: 纯文本或空文件（无合法图像头）
  getimagesize返回值   : false
  image_type_to_ext    : false（经空值传入）
  外层否定判断条件     : 判定失败并提示文件未知

Case E: 合法图像头加附加元数据或尾部字节
  getimagesize返回值   : 仍可能返回有效尺寸数组
  原始附加内容         : 未经重编码直接原样保留
  风险条件             : 需与文件包含或不当解析配置同时存在

[对照矩阵2] 安全架构对比（代码审计结论）
  当前实现 : 仅依赖getimagesize头探测+松散stripos比较+Web目录直存
  加固目标 : 上传错误码校验+严格全等匹配+finfo交叉核验+重编码+非Web根目录存储
```

5、工程级修复与安全加固。工程级修复必须采用纵深防御策略，而不是把`getimagesize()`当作唯一闸门。首先，显式检查`$_FILES["upload_file"]["error"] === UPLOAD_ERR_OK`、`is_uploaded_file()`以及文件体积上限，并关闭以`error_reporting(0)`全面静默的做法，将异常写入受控日志。其次，使用严格白名单数组与全等比较替代字符串`stripos()`，例如以`IMAGETYPE_JPEG`、`IMAGETYPE_PNG`、`IMAGETYPE_GIF`整型常量作为键映射服务端固定扩展名（`.jpg`、`.png`、`.gif`），同时用`finfo_file()`读取真实MIME类型进行交叉核验。再次，对确认格式的图片执行完整解码与重新编码输出，剥离元数据与尾部多余字节，使用`random_bytes()`生成不可预测的随机文件名。最后，将文件存放在Web根目录之外，通过带权限校验与`X-Content-Type-Options: nosniff`响应头的下载接口输出，并彻底修复根目录`include.php`的任意文件包含缺陷。

6、修复后回归验证。修复完成后应在本地受控环境执行四组回归测试。第一组验证合规PNG、JPG、GIF图片可正常上传并通过安全代理接口预览，响应头包含正确MIME与`nosniff`标识。第二组验证BMP、TIFF等非白名单图像格式被严格拒绝，不再因`stripos()`返回`false`而误放行。第三组验证纯文本、超大小文件与缺失文件字段均返回统一错误提示并在服务端日志中产生可追踪记录。第四组核查磁盘落盘文件，确认元数据与尾部附加测试文本已被重编码流程清除，且上传目录在Web服务器上已禁用任何动态脚本解析并阻断直接静态访问敏感扩展名。本文基于本地upload-labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、忽略stripos返回false与大于等于零的松散比较。

- 现象：审计时容易误以为`$types`字符串已将结果限定为JPEG、PNG、GIF三类，但上传其他图像格式时仍可能成功落地。
- 原因：PHP中`stripos()`未找到子串返回布尔`false`，而`false >= 0`在松散比较下被强转为`0 >= 0`并计算为真。
- 解决：改为严格不等比较确认`stripos()`返回值非布尔`false`，或直接使用整型常量白名单映射数组杜绝字符串查找。

2、把getimagesize当作完整文件内容校验工具。

- 现象：含合法图像头但夹带附加文本的文件依然通过检测，原字节被完整保留在上传目录中。
- 原因：`getimagesize()`仅解析文件头部魔数与元数据尺寸，不验证尾部完整性，也不会执行像素重编码。
- 解决：将其作为前置初筛，后端结合`finfo`、完整图像重编码与存储隔离共同构成防御边界。

3、混淆JPEG返回扩展名与前端任务描述。

- 现象：上传JPG图片后生成的文件后缀变成`.jpeg`而非`.jpg`，导致后续依赖精确后缀名的比对或清理规则失配。
- 原因：`image_type_to_extension(IMAGETYPE_JPEG)`默认返回带点号的`.jpeg`字符串。
- 解决：在服务端建立显式映射表，将`IMAGETYPE_JPEG`统一规范化为业务约定的`.jpg`并保持与响应MIME一致。

4、忽略文件包含入口与存储目录权限叠加效应。

- 现象：单看上传页面已将后缀固定为图片扩展名，误判系统不存在代码执行风险。
- 原因：`Pass-15`与根目录`include.php`共存，未隔离的存储目录配合动态文件包含会放大非执行后缀文件的危害。
- 解决：遵循CWE-434与CWE-98防护原则，修复文件包含白名单并将上传文件移出Web可直接访问和包含的路径。

## 六、问题与解答

**问：为什么仅靠getimagesize函数无法彻底防范恶意文件上传风险？**

答：因为`getimagesize()`的设计目标是快速读取图像宽高与类型元数据，它只检查文件头部特征字节与必要结构字段，并不会逐字节验证图像尾部的合法性，也不会重新编码或清除注释段、EXIF字段以及文件末尾附加的数据。在单独存在且禁止脚本解析的静态存储中风险相对可控，但一旦系统同时存在文件包含漏洞、错误解析规则或下载时响应头缺失，这些保留下来的非图像内容就会被重新解释，因此必须叠加白名单映射、完整重编码与存储隔离。

**问：Pass-15源码第11行的stripos松散比较问题具体如何触发？**

答：源码第7行定义了`$types = ".jpeg|.png|.gif"`，第11行却写成`stripos($types,$ext)>=0`。在PHP松散比较语义中，当`$ext`为`.jpeg`时匹配位置是0，`0>=0`为真。但当传入不在`$types`中的图像扩展名（例如`.bmp`或`.tiff`）时，`stripos()`返回布尔`false`，PHP在比较运算符`>=`两侧将`false`隐式转换为整数0，同样得到真值。只有`$info[2]`本身失败返回`false`时才被外层否定判断挡住，正确写法应使用严格全等或严格不等运算符与`false`比较。

**问：Pass-15不再使用用户原始文件名是否意味着命名完全安全？**

答：并不意味着完全安全。源码虽然丢弃了客户端提交的文件名并改用`rand(10, 99).date("YmdHis").$res`，规避了原始后缀伪造与路径穿越问题，但两位随机数叠加秒级时间戳的熵值极低，同一秒内仅存在90种可能组合，容易被枚举定位或发生同名覆盖。同时，在`config.php`中`UPLOAD_PATH`位于Web可访问目录，缺乏访问控制与响应头约束，工程上应改用`random_bytes()`或UUIDv4生成高熵名称，并将元数据映射写入数据库管理。

**问：在PHP环境中如何排查error_reporting(0)对上传审计的影响？**

答：根目录`config.php`第3行全局设置了`error_reporting(0)`，这会静默吞掉`getimagesize()`读取失败、`image_type_to_extension()`参数类型不匹配以及`move_uploaded_file()`权限不足等关键告警，导致审计人员只看到通用的`文件未知`或空白响应。排查时应在本地测试环境临时开启`display_errors`与日志记录，重点观察`$_FILES["upload_file"]["error"]`、PHP版本差异以及`UPLOAD_PATH`写权限，生产环境则应关闭前台回显并改为写入集中式安全日志。

**问：修复Pass-15时为什么还要同步检查根目录include.php？**

答：文件上传防护与文件包含防护属于协同防线。即使上传模块固定了图片扩展名并强化了类型检测，如果根目录`include.php`仍保留`include $_GET["file"]`这类无过滤动态包含代码，任意历史留存文件或未来引入的非预期文件都可能被作为PHP源码解析执行。将`include.php`改为硬编码允许列表或彻底下线测试入口，才能阻断上传点与包含点之间的风险串联，体现防御架构的最小暴露原则。

## 七、总结

- `getimagesize()`仅属于头部元数据探测，不能代替完整的像素重编码与内容净化流程。
- PHP字符串查找函数返回`false`时必须与`false`做严格不等比较，杜绝`false >= 0`隐式强转导致白名单失效。
- 使用整型类型常量映射到服务端固定扩展名，并结合`finfo`真实MIME检测与高熵随机命名降低风险。
- 上传目录隔离、关闭脚本执行与修复伴生文件包含入口同样关键，避免单点防线失效引发连锁问题。

参考资料：[Upload-Labs官方项目](https://github.com/c0ny1/upload-labs)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
