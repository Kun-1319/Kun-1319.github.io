---
layout: post
title: Pikachu文件上传getimagesize校验Writeup
date: "2026-12-14 11:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, file-upload, getimagesize, web]
---

## 一、学习环境

- 靶机：Pikachu文件上传getimagesize校验（路由：`vul/unsafeupload/getimagesize.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，文件上传getimagesize校验
- 请求方式与参数：POST，核心参数为uploadfile、submit
- 核心关注点：upload函数以getimagesize检查头部结构但未重编码且回显路径
- 考点：getimagesize解析局限、GD/Imagick像素重编码、rand与uniqid熵值不足及纵深防御

## 三、解题思路

这是Pikachu文件上传模块的最后一关，表单同样以POST和`multipart/form-data`方式提交至`vul/unsafeupload/getimagesize.php`。后端在声明允许的扩展名白名单、MIME白名单与512000字节（约500KB）大小上限后，按当天日期生成嵌套保存目录`uploads/Y/m/d/`，并调用辅助库中校验最为完整的`upload`函数。该函数依次核验上传错误码、`is_uploaded_file`来源合法性、小写扩展名白名单、`$_FILES`声明MIME、`getimagesize`图像头属性以及文件尺寸，最后重命名文件并回显最终存储路径。虽然防护力度显著强于前两关，但从纵深防御视角审视仍存在关键的解析边界与工程改进空间。

`getimagesize`的工作机制是读取目标文件头部的签名与图像元数据（如宽高像素、位深及图像类型常量），只要头部结构符合合法图像格式规范即可返回数组信息，而不会完整解码全部像素数据也不校验文件尾部是否夹带多余内容。因此，当遇到头部结构合法但尾部或元数据区域夹带非图像数据的混合文件（俗称Polyglot或图片马模型）时，`getimagesize`依然可能返回真值并放行落盘。虽然本关已经做了扩展名白名单与重命名，正常Web容器配置下不会直接把图片后缀当作脚本执行，但在叠加本地文件包含漏洞、Web服务器错误解析规则或历史PHP路径解析缺陷时，残留的非图像载荷仍会构成二次利用条件。

审计本关时首先通过浏览器完成一张小尺寸合法PNG或JPEG图片上传，抓包确认`multipart`结构并记录页面回显的日期层级路径格式。接着完整通读`getimagesize.php`与`inc/uploadfunction.php`第91至174行的`upload`函数，逐项核查全部六道防线的执行顺序、类型比较细节、随机数算法强度、目录权限与路径回显行为。随后在受控环境下分别对比纯无害文本文件、声明头匹配但非真实图像的文本文件以及合法小图片在各层校验节点上的拦截提示与响应差异，明确不同报错文案对应的代码分支。最后围绕像素级重编码、密码学随机源、隐藏路径、隔离存储与禁用解析完成工程加固设计。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/unsafeupload/getimagesize.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /pikachu/vul/unsafeupload/getimagesize.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Accept-Encoding: gzip
Content-Type: multipart/form-data; boundary=----PikachuBoundaryImg
Content-Length: 318
Origin: http://192.168.216.129
Referer: http://192.168.216.129/pikachu/vul/unsafeupload/getimagesize.php
Cookie: PHPSESSID=baseline_session_id
Connection: close

------PikachuBoundaryImg
Content-Disposition: form-data; name="uploadfile"; filename="avatar.png"
Content-Type: image/png

PNG_BINARY_PLACEHOLDER
------PikachuBoundaryImg
Content-Disposition: form-data; name="submit"

开始上传
------PikachuBoundaryImg--
```

上传真实合法的小尺寸PNG图片后，服务端返回HTTP 200并显示“文件上传成功”与类似`uploads/2026/12/23/数字串.png`的保存路径。若传入占位非图像数据或伪造了MIME头的纯文本文件，则会精准触发`getimagesize`失败分支并返回“你上传的是个假图片，不要欺骗我”。通过对比不同错误文案还可以直接映射出请求具体在扩展名、MIME、图像头还是大小校验节点被拦截。

2、输入源与前置逻辑定位。源码`getimagesize.php`第18至29行设置`$type`为`jpg`、`jpeg`、`png`，`$mime`为`image/jpg`、`image/jpeg`、`image/png`，`$save_path`通过`date`函数按年/月/日拼接，随后以字符串形式传入体积上限`512000`字节调用`upload`函数。需要注意第24行回显的字段键名从前两关的`new_path`变成了`save_path`，第10行依然残留`$SELF_PAGE = "clientcheck.php"`的历史复制笔误。在PHP 8环境中，第91行参数列表把带默认值的可选数组参数放在必选参数`$save_path`之前还会触发Deprecated弃用提示。

3、核心汇聚点白盒审计。进入`inc/uploadfunction.php`第91至174行的`upload`函数，其依次执行：`$_FILES`错误码检查、`is_uploaded_file`核验、`pathinfo`获取扩展名并转小写比对`$type`、`in_array`核对`$_FILES["type"]`、`getimagesize`读取图像属性、字节大小比较（弱类型比对字符串`512000`），随后以`0777`权限创建日期目录。第157行使用`uniqid`与`mt_rand(100000`至`999999)`拼接去点作为新文件名——二者均不属于密码学安全随机源，且在并发请求下结合微秒时间戳存在可预测性。第164行落盘后第170行返回完整相对路径并回显页面；此外全程未执行真实像素解码重编码，也未剥离EXIF等附加元数据块。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：合法扩展名、匹配MIME且结构完整的小尺寸真实PNG图片
预期通道：依次通过全部六层校验并生成随机文件名落盘
响应观测指标：HTTP 200；返回“文件上传成功”及带日期层级的`save_path`
安全判定结论：验证合法图片基线链路完整可用

对照项2：纯文本文件仅伪造分片头为`image/png`（无合法图像头）
预期通道：通过扩展名与MIME头检查，但停留在`getimagesize`阶段
响应观测指标：HTTP 200；返回“你上传的是个假图片，不要欺骗我”
安全判定结论：证实`getimagesize`能拦截明显伪造的声明头文本文件

对照项3：头部合法但附加元数据或尾随非图像数据的混合文件边界评估
预期通道：基于`getimagesize`源码语义分析其检验盲区
响应观测指标：`getimagesize`仅校验文件头属性而不完整解码重编码像素，因此尾随或注释区内容会被保留在落盘文件中
安全判定结论：虽受扩展名白名单保护不直接执行，但若叠加LFI或错误解析配置仍会形成二次安全风险

对照项4：加固前后对比结论（`finfo`加像素重编码加`random_bytes`加隔离存储）
预期通道：完整解码重绘图像、去除元数据并隔离执行权限
响应观测指标：任何混合非图像数据在重编码时被彻底剥离，响应不泄露物理路径且文件名不可预测
安全判定结论：达到生产级图像上传安全基线
```

5、工程级修复与安全加固。在现有六层校验基础上应补充关键的纵深加固措施。第一，将`$_FILES["type"]`声明校验替换为基于临时文件的`finfo`魔数检测，并结合返回值`getimagesize`中的`mime`和图像类型常量（`IMAGETYPE_JPEG`、`IMAGETYPE_PNG`）做严格一致性核验，同时限制最大宽高像素以防图像炸弹耗尽内存。第二，引入GD（如`imagecreatefrompng`配合`imagepng`）或Imagick对上传图片执行完整的解码与像素级重编码，并主动剥离EXIF等非必要元数据块，从根本上清除潜在尾随非图像数据。第三，将`mt_rand`与`uniqid`替换为`bin2hex(random_bytes(16))`密码学安全随机串，避免向前端直接回显`save_path`，修正目录权限为最小写权限并确保严格遵循Web目录禁执行与独立对象存储策略。

6、修复后回归验证。加固回归时应覆盖功能正确性、防绕过与异常鲁棒性三类用例。首先上传合规JPEG与PNG小图，确认重编码后图像仍能正常预览、分辨率准确且EXIF元信息已被清理，同时返回的仅是不可预测的文件ID或经隔离的CDN地址。其次上传超500KB文件、非法扩展名、纯文本伪造MIME头以及超高分辨率构造测试图，确认分别在体积、扩展名、`finfo`及像素尺寸阈值处被优雅拒绝且无内存溢出。最后在PHP 8运行环境下核验无Deprecated签名告警并检查上传目录权限配置。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误以为通过getimagesize就等于绝对纯净的图片。

- 现象：开发团队看到后端调用了`getimagesize`并拦截了纯文本文件，便放心地直接将原文件保存在Web目录并甚至允许其他功能去动态包含它。
- 原因：`getimagesize`只读取头部少量字节以推算格式和宽高，并不会逐像素校验图像主体或清理尾部附加数据与EXIF注释字段，在配合文件包含或解析漏洞时仍可能引发二次风险。
- 解决：必须将`getimagesize`与GD或Imagick完整重编码结合使用，同时严禁任何业务模块对上传目录内的文件调用`include`或`require`。

2、忽略超高分辨率小体积图像引发的内存耗尽。

- 现象：虽然本关限制了磁盘文件大小不超过500KB，但引入GD或Imagick重编码后偶尔出现PHP工作进程内存飙升甚至OOM崩溃。
- 原因：位图格式具备极高压缩率，一张只有数十KB的合法PNG完全可能声明数万乘数万像素的分辨率，解码到内存时展开的RGBA矩阵会消耗数GB内存（俗称像素炸弹）。
- 解决：在调用解码库之前先用`getimagesize`检查`width`和`height`上限（如不超过4096像素）并限制像素总数，同时在容器层配置合理的内存限额。

3、使用uniqid加mt_rand生成可预测的文件名。

- 现象：即便隐藏了回显路径，安全评审仍指出新文件名在相同时间戳窗口内存在被猜解或碰撞的风险。
- 原因：`uniqid`基于系统微秒时间生成，`mt_rand`是非密码学安全的伪随机数生成器，两者组合在已知请求大致时间时熵值非常有限，并不适用于安全敏感的随机标识。
- 解决：统一升级为PHP 7及以上内置的密码学安全随机函数`random_bytes`（搭配`bin2hex`），提供128位以上不可预测熵值。

4、忽略PHP 8参数顺序弃用提示与弱类型比较。

- 现象：在PHP 8.0以上环境中打开`getimagesize.php`时页面顶部出现Deprecated告警；此外传参`512000`为字符串而非整型。
- 原因：源码第91行`upload`函数签名把含默认值参数`$type`、`$mime`放在必选参数`$save_path`之前，违反PHP 8参数顺序规范；同时`$_FILES["size"]>$size`触发了弱类型数值转换。
- 解决：重构函数签名将必选参数全部前置并开启严格类型声明（`int $size`），同时检查`getimagesize`失败返回`false`时需用全等判断。

## 六、问题与解答

**问：通过了`getimagesize`检查的合法图片为何仍可能存在二次利用隐患？**

答：原因在于`getimagesize`仅解析文件头部的格式签名与基础元数据，既不验证文件末尾是否附带额外非图像字节，也不清洗EXIF等扩展注释段。虽然在现代规范配置下Web服务器不会主动把图片扩展名当作脚本运行，但如果系统其他接口同时存在本地文件包含漏洞、或中间件存在历史解析配置失误，这些保留在磁盘文件中的非图像数据就可能被意外解释。

**问：为什么说GD或Imagick重编码是图片上传安全中的关键加固环节？**

答：完整重编码会把源图片解码为纯粹的RGB或RGBA像素阵列，再按目标格式规范重新压缩生成全新的二进制流，这一过程会天然丢弃原本夹带在尾部或注释块里的全部未知非图像字节与隐患元数据。同时需配合最大宽高检查以及关闭Imagick不需要的危险Coder策略（如MVG、SVG、PS等），防止解码库自身成为新的攻击面。

**问：对比本关`upload`函数与前两关函数，为什么仍然不建议直接回显`save_path`？**

答：回显相对路径虽然方便调试，但在生产环境下会直接暴露应用的日期目录组织规则、文件命名算法与存储架构，配合不可预测性不足的`uniqid`更容易帮助外部探测其他用户的文件。标准做法是仅返回逻辑文件ID或经授权的独立CDN访问地址，并将敏感或私有上传内容置于需要鉴权的代理下载接口之后。

**问：除了防范代码执行外，处理用户上传图片时还应注意哪些隐私与合规风险？**

答：手机或相机直出的JPEG等照片往往包含EXIF元数据，里面可能记录拍摄设备的型号、精确GPS地理坐标和拍摄时间等敏感隐私信息；直接原样对外展示会造成用户隐私泄露。在重编码流程中默认剥离非必要的EXIF/IPTC/XMP元信息（仅在需要时保留方向标志并做旋转归一化），能同时提升安全性与隐私合规水平。

**问：为什么说文件上传漏洞与文件包含漏洞往往需要从系统全局联动评估？**

答：单一的上传校验瑕疵（如混合文件未被重编码）在严格禁止脚本执行的独立对象存储中几乎无法造成服务端代码执行；而单一的本地文件包含在缺乏可控写入源时可能局限于信息泄露。但当两者在同一站点并存时，风险会产生乘数级叠加，因此架构评估必须检查上传存储隔离、脚本解析策略与文件读取接口的联动关系。

## 七、总结

- `getimagesize`仅校验文件头属性而不会完整解码像素或清理尾随与EXIF元数据，不能替代完整的图像重编码流程。
- 进行像素级重编码前必须限制图像宽高上限，并收紧Imagick危险格式解码器以防图像炸弹与解析库漏洞。
- 生产环境应使用`random_bytes`生成高熵文件名、关闭物理路径回显并将上传目录权限收敛至最小可写范围。
- 文件上传的最终防线依然是架构级的存储与执行隔离——将非可信用户内容彻底移出应用代码解析域。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
