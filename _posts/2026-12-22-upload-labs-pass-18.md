---
layout: post
title: Upload-Labs第18关先落地后校验TOCTOU条件竞争审计Writeup
date: "2026-12-22 16:00:00 +0800"
categories: [CTF, Upload-Labs, Web]
tags: [upload-lab, file-upload, toctou, race-condition, unlink, web]
---

## 一、学习环境

- 靶机：Upload-Labs第18关先落地后校验TOCTOU条件竞争审计（目录：`Pass-18/index.php`）
- 地址：本地phpStudy环境upload-labs靶场（`D:\phpstudy_pro\WWW\upload-labs\Pass-18`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、VS Code代码审计

## 二、题目信息

- 平台：Upload-Labs
- 题型：Web，文件上传第18关
- 请求方式与参数：POST（multipart/form-data），核心参数为`upload_file`（上传文件字段）与`submit`（表单提交触发标志）
- 核心关注点：`move_uploaded_file()`先落地、`in_array()`后校验、`rename()`与`unlink()`非原子时序
- 考点：TOCTOU（检查时与使用时分离）原理、先写盘后删除竞争窗口、缺失`basename()`与大小写敏感校验

## 三、解题思路

前面十七关主要围绕校验规则本身展开，例如黑名单、白名单、路径参数与文件内容识别。Pass-18则切换到了另一个同样致命但常被新手忽略的维度——并发时序安全（TOCTOU，Time-of-Check to Time-of-Use）。从本地真实源码`Pass-18/index.php`可以看到，全篇只有二十余行核心代码，逻辑看似简洁清晰，甚至采用了严格的小写白名单`array("jpg","png","gif")`。然而仅仅因为把`move_uploaded_file()`放在了扩展名校验之前，就打开了并发条件竞争的时间窗口，使白名单防线在高并发视角下出现结构性缺口。

服务端收到表单提交后，定义白名单`$ext_arr = array("jpg","png","gif")`，读取原始文件名`$file_name = $_FILES["upload_file"]["name"]`与临时文件`$temp_file`，截取点号后扩展名`$file_ext = substr($file_name,strrpos($file_name,".")+1)`，并直接拼接落地路径`$upload_file = UPLOAD_PATH . "/" . $file_name`。第16行立即执行`move_uploaded_file($temp_file, $upload_file)`，把未经任何校验的文件以用户原始文件名写入公开的`../upload/`目录。直到第17行才检查`in_array($file_ext,$ext_arr)`：若合法则调用`rename($upload_file, $img_path)`重命名，若不合法则提示错误信息并调用`unlink($upload_file)`删除。这种“先落地公开目录、后校验再删除或重命名”的顺序，制造了一个可被并发访问命中的短暂存在窗口。

审计并发与文件操作代码时，应重点关注状态变更的原子性与暴露时机。第一，绘制每个文件的生命周期状态机，标记文件从临时目录进入Web公开目录的确切行号，对比白名单校验、内容检测与重命名的先后顺序。第二，核查用户可控文件名`$file_name`是否经过`basename()`处理，确认`UPLOAD_PATH . "/" . $file_name`是否存在路径拼接越界风险。第三，检查清理语句`unlink()`是否具备失败检测与并发异常保护，以及白名单检查是否存在大小写、无点号文件名、缺MIME检测等问题。第四，结合Web服务器多线程或并发进程模型评估磁盘文件短暂暴露的真实风险。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Pass-18/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /upload-labs/Pass-18/index.php HTTP/1.1
Host: 192.168.216.129
Content-Type: multipart/form-data; boundary=----WebKitFormBoundaryPass18
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Connection: close

------WebKitFormBoundaryPass18
Content-Disposition: form-data; name="upload_file"; filename="avatar.png"
Content-Type: image/png

[binary PNG image content]
------WebKitFormBoundaryPass18
Content-Disposition: form-data; name="submit"

上传
------WebKitFormBoundaryPass18--
```

上传合规文件`avatar.png`时，文件先落盘至`../upload/avatar.png`，紧接着命中`in_array()`白名单分支并被`rename()`为`../upload/两位随机数+时间戳.png`，前端显示最终图片。上传非白名单后缀文件（例如`.txt`）时，从HTTP响应结果看提示`只允许上传.jpg|.png|.gif类型文件`，事后检查目录也看不到该文件。正是因为事后黑盒观测看不到残留文件，单次手动测试极易忽略第16行与第23行之间短暂存在的文件落地窗口，必须通过白盒审计才能第一时间发现根本缺陷。

2、输入源与前置逻辑定位。逐行追踪第11至14行可以发现多处卫生缺失。首先，`$file_name`直接取自`$_FILES["upload_file"]["name"]`，未做`basename()`过滤，未剔除控制字符，也未限制长度。其次，`$file_ext = substr($file_name,strrpos($file_name,".")+1)`存在边界漏洞：若上传文件名不包含点号，`strrpos()`返回`false`，在算术运算`false + 1`中变成1，截取结果成为去掉首字符的整个文件名，而非空扩展名。再次，整个流程完全没有检查`$_FILES["upload_file"]["error"]`、文件大小、MIME头或真实文件内容，也没有在`rename()`或`unlink()`前确认操作返回值。提示文件`helper.php`直接写明`需要代码审计`，提醒学习者不要局限于单次响应表面。

3、核心汇聚点白盒审计。Pass-18的核心风险属于典型的TOCTOU时序缺陷与文件操作非原子性问题。在多并发Web服务架构中，第16行`move_uploaded_file()`完成文件落盘后，操作系统文件系统索引立即可见该路径；直到第17行`in_array()`判断及第23行`unlink()`系统调用完成前，另一条并发HTTP请求可能在毫秒级甚至微秒级窗口内访问到这个尚待删除的原始路径。即便上传的是白名单内的图片文件，第16行至第19行`rename()`之间也同样存在以原始文件名短暂暴露的窗口，而且可能与同目录下其他并发上传的同名文件产生竞态覆盖。此外，如果磁盘I/O繁忙、`unlink()`因权限或文件句柄占用（尤其在Windows环境）失败，或PHP进程在两个调用之间异常退出，非法文件就会从“瞬时存在”变成“长期滞留”。从安全分类来看，该缺陷同时落入不安全文件上传与并发竞争条件两个高层范畴。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[时序对照] Pass-18请求生命周期与状态暴露窗口（防御审计视图）
T0: 客户端提交上传请求，PHP将其接收至系统受保护临时目录
    -> 状态：Web不可直接访问（安全阶段）
T1: 执行第16行：move_uploaded_file($temp_file与目标路径)
    -> 状态：不可信文件进入公开目录（风险窗口开启）
T2: 执行第17行：in_array校验扩展名是否在允许集合
    -> 状态：仍处于公开目录，等待分支决策
T3a (合法后缀): 执行第19行：rename重命名为随机前缀加后缀
    -> 状态：窗口结束，但此前已短暂暴露原文件名且存在同名覆盖风险
T3b (非法后缀): 执行第23行：unlink删除原路径文件
    -> 状态：窗口结束，但若句柄占用或进程中止则文件永久滞留

[对照矩阵] 错误实现与原子化安全实现
  当前实现（先落地后校验）
    1. 写公开目录 -> 2. 查白名单 -> 3a. 重命名 / 3b. 删除
    缺陷：存在T1-T3暴露窗口、缺basename、缺内容校验、删改无返回值检查

  安全实现（先校验后原子落盘）
    1. 错误码与大小检查 -> 2. 在私有临时目录查白名单与MIME/内容
    3. 重编码生成新文件 -> 4. 高熵随机名一次性写入非Web根目录
    效果：不可信文件零秒暴露，彻底消除TOCTOU竞争窗口

[附加缺陷核查]
  无点号文件名 : strrpos返回false，false+1导致substr从下标1误截取
  大写扩展名   : 未执行strtolower，合规.JPG被错误拒绝
  返回值检查   : rename()与unlink()未判断返回值，异常静默吞没
```

5、工程级修复与安全加固。彻底根除TOCTOU条件竞争的唯一原则是改变状态变更顺序，让未经完全验证的字节永远没有机会进入Web可访问目录。首先，在PHP临时文件`$temp_file`阶段即完成全部校验：检查上传错误码、文件大小、严格小写白名单扩展名（使用`pathinfo($name, PATHINFO_EXTENSION)`并先确认返回值非空）、`finfo_file()`真实MIME类型以及必要的图像重编码净化。其次，摒弃任何以用户原始文件名写盘的做法，直接用`bin2hex(random_bytes(16))`加服务端白名单映射后缀生成目标路径，只在所有验证100%通过后执行一次`move_uploaded_file()`或同分区原子`rename()`写入最终存储位置。再次，将最终存储目录移出Web根目录或部署在禁用脚本执行的独立对象存储服务中，配置`X-Content-Type-Options: nosniff`。最后，严密检查所有文件系统调用的返回值，失败时写入结构化审计日志并立即中止流程。

6、修复后回归验证。修复后的回归验证不应只做单次功能测试，而应同时检验并发安全与边界条件。第一，验证正常PNG、JPG、GIF文件可成功保存并以高熵随机名经受控接口读取。第二，在本地隔离测试环境中验证非法扩展名、无点号文件名及超大文件在上传前即被拒绝，检查目标存储目录在全过程及并发压力下均不出现任何原始文件名或临时文件痕迹。第三，模拟并发上传同名合规文件，确认系统为每次请求分配唯一随机名且互不覆盖，文件系统返回值异常时有日志告警。第四，核查Web服务器配置，确认上传目录本身已关闭动态脚本解释执行权限。本文基于本地upload-labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、仅靠黑盒单次测试误判上传功能安全。

- 现象：单次上传非法后缀后收到拦截提示，检查目录也无残留，因此错误结论为漏洞不存在。
- 原因：先落地后删除的窗口极短，单次顺序测试无法观测到并发时序下短暂存在的中间状态。
- 解决：结合白盒代码审计逐行绘制文件生命周期图，确保所有校验都严格先于公开目录写入操作。

2、误以为存在unlink清理步骤就能消除风险。

- 现象：认为代码最后已经执行删除逻辑，即使顺序颠倒也无实质危害。
- 原因：`move_uploaded_file()`与`unlink()`非原子操作，中间存在时间差，且Windows文件锁或异常退出都会导致删除失败。
- 解决：重构为先校验、先净化、最后以随机名一次性写入非Web执行目录，消除“事后补救”模式。

3、忽略strrpos返回false导致的下标计算错误。

- 现象：上传无后缀文件时，扩展名判断变量变成奇怪的子串甚至意外触发误判。
- 原因：`strrpos($file_name,".")`找不到点号返回`false`，参与`+1`运算后被强转为整数1。
- 解决：使用`pathinfo($file_name, PATHINFO_EXTENSION)`提取扩展名，并对无扩展名文件直接拒绝。

4、未检查rename与unlink返回值及目录穿越。

- 现象：并发冲突或权限异常时系统仍标记成功或静默残留非法文件。
- 原因：代码未判断`rename()`和`unlink()`返回布尔值，也未对用户文件名执行`basename()`净化。
- 解决：严禁使用用户原始文件名落盘，并对关键文件操作做返回值断言与失败回滚日志记录。

## 六、问题与解答

**问：什么是文件上传场景中的TOCTOU条件竞争漏洞？**

答：TOCTOU指检查时间（Time of Check）与使用时间（Time of Use）分离引发的并发安全缺陷。在Pass-18中，代码实际上是“先落地使用空间、再检查、最后删除或重命名”。只要不可信文件在验证完成前短暂出现在Web可访问目录内，系统就会打开一个竞争窗口，并发请求便可能在清理完成前触达该路径。根源在于校验逻辑与文件系统状态变更之间缺乏原子性与正确先后顺序。

**问：为什么Pass-18即使用上了白名单扩展名仍然不安全？**

答：白名单本身是正确方向，但前提是它必须在文件离开受保护临时区之前生效。Pass-18把`move_uploaded_file()`放在`in_array()`白名单判断之前，导致白名单实际上退化成了“事后删除清单”。此外该代码还缺乏真实MIME与文件内容校验、未处理大小写归一化、未调用`basename()`且没有检测`unlink()`是否真正成功，因此白名单机制在时序和深度两个维度都存在缺口。

**问：在Windows环境中文件锁对Pass-18的unlink清理有何影响？**

答：在Windows文件系统下，如果某个文件正被Web服务线程、杀毒软件扫描引擎或并发读取请求打开句柄，后续的`unlink()`删除操作很容易失败并触发权限或占用错误。由于根目录`config.php`开启了`error_reporting(0)`且代码未校验`unlink()`返回值，这种失败会被完全掩盖，原本以为只会短暂存在的非法文件就会长期停留在公开目录中，显著放大了风险持续时间。

**问：Pass-18第13行使用strrpos加1提取扩展名有什么边界缺陷？**

答：当上传文件名包含点号时，`strrpos()`能找到最后一个点号位置并正确向后截取扩展名。但如果文件名完全不含点号（例如`test`），`strrpos()`返回布尔`false`。PHP在执行`false + 1`时会将`false`隐式转为0再加1，结果`substr("test", 1)`返回`est`。在极端构造下这种行为会导致扩展名判定逻辑与预期脱节，正确写法应先判断是否含点号或统一使用`pathinfo()`。

**问：工程上如何从架构层面彻底杜绝上传条件竞争？**

答：核心原则是“不可信状态绝不进入公开路径”。第一步在系统临时目录或私有暂存区完成所有扩展名、大小、MIME与图像重编码检查。第二步使用`random_bytes()`生成全新唯一文件名，绝不沿用客户端文件名。第三步将最终产物写入非Web根目录或关闭脚本解释器的对象存储中，若需同盘移动则确保操作原子性。即使后续步骤意外中断，滞留的也只是不可直接访问的私有临时文件并可由定时任务安全回收。

## 七、总结

- 任何先将不可信文件写入公开目录再做校验与删除的设计，都存在固有的TOCTOU竞争窗口。
- 黑盒单次测试容易漏判时序漏洞，必须结合白盒源码绘制文件生命周期与状态迁移图。
- 确保所有检查、净化与重命名均在不可访问的私有临时区完成，再一次性落盘至无执行权限存储。
- 避免使用`strrpos()+1`手写扩展名解析，并始终检查`rename()`与`unlink()`等关键文件操作返回值。

参考资料：[Upload-Labs官方项目](https://github.com/c0ny1/upload-labs)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
