---
layout: post
title: Upload-Labs第01关前端校验缺陷Writeup
date: "2026-12-04 16:00:00 +0800"
categories: [CTF, Upload-Labs, Web]
tags: [upload-lab, file-upload, client-side-validation, javascript, file-extension, web]
---

## 一、学习环境

- 靶机：Upload-Labs第01关前端校验缺陷（目录：`Pass-01/index.php`）
- 地址：本地phpStudy环境upload-labs靶场（`D:\phpstudy_pro\WWW\upload-labs\Pass-01`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools、VS Code

## 二、题目信息

- 平台：Upload-Labs
- 题型：Web，文件上传第01关
- 请求方式与参数：POST，核心参数为upload_file与submit
- 核心关注点：move_uploaded_file未做服务端校验直接写入UPLOAD_PATH
- 考点：前端JavaScript校验不可信、客户端与服务端信任边界、后缀截取逻辑差异、白名单与存储隔离

## 三、解题思路

文件上传功能广泛用于头像设置、附件提交与素材管理场景，是Web应用暴露外部输入面的关键入口之一。如果系统将文件类型合法性判断完全委托给浏览器端脚本，攻击者只需脱离页面交互或修改传输请求即可绕过界面约束，服务端却仍以无条件信任的态度接收并持久化文件。Upload-Labs第01关正是为了直观呈现这种信任边界错位现象，帮助审计人员理解为何前端拦截只能优化用户体验而无法承担安全防线职责。

本关在前端表单中绑定onsubmit事件调用checkFile函数，利用DOM API读取upload_file输入框的字符串值，并通过lastIndexOf与substring截取最后一个点号之后的扩展名，再与allow_ext变量定义的点jpg、点png、点gif字符串进行indexOf子串匹配。值得注意的是，实际运行的index.php采用indexOf(ext_name)判断，而展示源码的show_code.php却写成indexOf(ext_name加竖线)判断，两处实现本身还存在逻辑不一致与子串误判缺陷。服务端接收POST请求后仅验证submit字段与UPLOAD_PATH目录存在性，随即把用户提交的原始文件名直接拼接到相对路径后调用move_uploaded_file完成落盘，全程缺失后缀校验、MIME检测、内容识别与随机重命名机制。

审计此类上传接口时应坚持前后端分离校验的基线视角，首先在浏览器DevTools中梳理表单enctype属性、提交字段名与前端拦截函数，判断校验是否仅停留在DOM层或静态脚本中。随后切入服务端PHP源码追踪$_POST与$_FILES数据流，逐项核查是否存在白名单过滤、路径规范化、文件内容特征检测及文件重命名步骤，并同步比对config.php中UPLOAD_PATH的相对目录定位与Web服务可执行权限。最后通过Burp Suite抓取正常图片基线与受控边界样本，用响应状态码、页面提示DOM与目录落盘命名行为验证服务端是否具备独立防御能力。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Pass-01/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /upload-labs/Pass-01/index.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8
Accept-Language: zh-CN,zh;q=0.9
Content-Type: multipart/form-data; boundary=----WebKitFormBoundaryPass01Demo
Content-Length: 312
Connection: close

------WebKitFormBoundaryPass01Demo
Content-Disposition: form-data; name="upload_file"; filename="baseline.png"
Content-Type: image/png

[合法PNG文件头89504E47与无害像素数据占位]
------WebKitFormBoundaryPass01Demo
Content-Disposition: form-data; name="submit"

上传
------WebKitFormBoundaryPass01Demo--
```

在Burp Suite Proxy与浏览器DevTools网络面板中观察正常PNG图片上传过程，可见浏览器先触发onsubmit中的checkFile校验函数并放行表单提交，随后向Pass-01/index.php发起multipart/form-data类型的POST请求。服务端返回HTTP状态码200，响应体在id为img的容器内输出包含../upload/baseline.png的img标签，未见报错提示文本，说明原始文件名被完整保留且upload目录具备写入与静态访问条件。

2、输入源与前置逻辑定位。前端输入源来自form表单中name属性为upload_file的文件控件与name属性为submit的提交按钮，提交动作由onsubmit属性调用checkFile函数预先检查，但浏览器脚本完全运行在用户可控环境中。进入Pass-01/index.php后，代码先引入config.php、head.php和menu.php，再通过isset($_POST["submit"])判断表单是否提交，并使用file_exists(UPLOAD_PATH)确认../upload目录存在。随后服务端直接读取$_FILES["upload_file"]["tmp_name"]作为临时文件路径，以及$_FILES["upload_file"]["name"]作为未经过滤的目标文件名，二者中间没有任何清洗或类型验证函数。

3、核心汇聚点白盒审计。核心汇聚点位于Pass-01/index.php第12行的move_uploaded_file($temp_file与$img_path)调用，其中目标路径$img_path由常量UPLOAD_PATH、斜杠字符和原始客户端文件名直接拼接而成，未执行basename提取、字符规范化或随机重命名。在客户端脚本侧，allow_ext字符串为“.jpg|.png|.gif”且未做大小写归一，同时未按分隔符拆分数组而是直接使用indexOf子串搜索，导致逻辑严谨性不足。在服务端侧，代码不仅缺失黑名单或白名单数组，也完全缺失trim、deldot、strtolower、str_ireplace等任何规范化步骤，导致文件保存类型与路径完全取决于外部HTTP请求报文。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项A：合法PNG图片基线
输入特征：标准PNG扩展名与image/png请求头及合法文件头
响应观测：HTTP状态码200，页面渲染img标签且路径保留原始文件名
安全判定：符合正常业务预期，但暴露出未重命名与直接可访问风险

对照项B：大小写差异扩展名样本
输入特征：合法图片内容搭配大写PNG后缀用于观察前端校验
响应观测：前端checkFile因未调用toLowerCase直接弹窗阻断提交
安全判定：前端校验策略粗糙，缺乏大小写规范化处理

对照项C：非图片扩展名受控占位样本
输入特征：纯文本无害占位内容且扩展名不在allow_ext白名单内
响应观测：脱离浏览器前端拦截后直达服务端，HTTP状态码200并成功落盘
安全判定：确认服务端缺失独立校验逻辑，存在高危任意文件上传风险

对照项D：展示源码与运行源码比对
输入特征：访问show_code参数页面与实际index.php脚本行号对照
响应观测：运行版为indexOf(ext_name)，展示版多出竖线拼接逻辑
安全判定：教学环境源码展示存在细节偏差，审计必须以实际执行文件为准
```

5、工程级修复与安全加固。修复此类缺陷的核心原则是建立不可绕过的服务端纵深防御体系，彻底取消对客户端脚本校验的安全依赖。首先应在服务端使用严格的文件扩展名白名单集合，对basename处理后的小写扩展名进行全等匹配，仅放行明确需要的图片格式。其次应结合PHP内置finfo扩展检测临时文件的真实MIME类型，并使用图像库重新解码与重编码生成干净的图片副本，以剥离潜在附加数据或元数据异常。最后应使用不可预测的随机UUID加白名单后缀重命名文件，将其存储在Web根目录之外的隔离目录中，或通过独立静态域名与禁止脚本执行的策略对外提供下载。

6、修复后回归验证。加固完成后应围绕正常业务与边界异常执行回归测试，先上传合规PNG、JPEG与GIF图片确认业务预览正常且存储名称已变为随机值，再确认物理文件落于隔离目录并附带安全的Content-Type与X-Content-Type-Options响应头。随后构造大写后缀、非白名单占位文本以及伪造MIME头等受控样本分别提交，验证服务端均能稳定返回统一拒绝提示且目标目录不产生任何异常落盘文件。本文基于本地upload-labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误将前端提示弹窗当作服务端拦截机制。

- 现象：学习者在浏览器中选择非图片文件时立即看到JavaScript弹窗提示不允许上传，于是误判该关卡已经实现完善的文件类型限制。
- 原因：浏览器在触发POST网络请求前就执行了onsubmit绑定的checkFile函数并return false中断提交流程，因此Burp Suite代理日志里看不到对应请求，容易造成服务端校验已生效的错觉。
- 解决：排查时务必对比浏览器DevTools网络面板是否真正发出HTTP请求，并直接阅读Pass-01/index.php的PHP代码段确认后端是否存在独立的扩展名与内容检查逻辑。

2、混淆show_code.php与index.php中的JS实现差异。

- 现象：阅读点击查看源码按钮弹出的代码片段时，发现allow_ext.indexOf(ext_name加竖线)按逻辑无法匹配末尾的点gif扩展名，与实际上传GIF成功的结果矛盾。
- 原因：Pass-01/show_code.php为静态展示模板且与实际执行的Pass-01/index.php未完全同步，实际脚本第76行并未拼接竖线分隔符，导致阅读展示代码会产生误判。
- 解决：进行白盒代码审计时应优先读取服务器上真实被Web解释器执行的index.php以及config.php等依赖文件，将show_code.php仅作为辅助参考并在记录中标明差异。

3、本地upload目录缺失导致提交后统一报错。

- 现象：上传完全合法的PNG测试图片时，页面仍返回提示UPLOAD_PATH文件夹不存在并要求手工创建，无法进入后续落盘验证阶段。
- 原因：config.php将UPLOAD_PATH定义为相对路径../upload，若初次部署或清理环境后删掉了根目录upload文件夹，file_exists检查会直接拦截所有上传分支。
- 解决：在启动本地phpStudy靶场前先检查D盘upload-labs根目录是否存在upload文件夹并确认运行账户具备写入权限，必要时新建目录并保留readme.php示例文件。

4、忽略submit字段导致重放请求无任何响应反馈。

- 现象：在手工构造或精简Burp Repeater中的multipart报文时删掉了submit表单项，结果服务端返回HTTP状态码200但页面既无图片预览也无错误提示。
- 原因：Pass-01/index.php第8行使用isset($_POST["submit"])作为进入上传处理分支的总开关，一旦缺失该字段，整段移动文件逻辑会被直接跳过。
- 解决：重放测试报文时务必完整保留所有表单辅助字段，建议先抓一次正常浏览器提交流程作为基线模板，再逐项做受控变量对照测试。

## 六、问题与解答

**问：既然前端JavaScript校验很容易被绕过那在实际项目中还有保留必要吗？**

答：前端校验在工程实践中依然具有重要价值，但它的定位必须是提升用户体验与减轻无效带宽消耗而非充当安全防线。当用户误选超大文件或错误文档格式时，前端即时提示可以避免漫长的网络传输与表单重载。在安全架构上，所有前端规则都必须在服务端使用白名单与内容识别完整复刻甚至更加严格，从而在信任边界内形成真正可靠的防护闭环。

**问：为什么说allow_ext使用indexOf进行子串匹配存在逻辑缺陷？**

答：因为indexOf函数只判断目标字符串是否作为连续子串出现在参考串中，而不校验边界分隔符与完整相等关系。当allow_ext为点jpg竖线点png竖线点gif时，像点j或点jp这样的截断后缀同样能返回非负索引从而通过前端检查。正确做法是将允许后缀存入独立数组并使用toLowerCase与精确相等或Set集合查询进行比对，从根本上消除子串碰撞隐患。

**问：直接把原始文件名拼接进UPLOAD_PATH除了类型风险还有什么隐患？**

答：除了允许非预期扩展名落地外，直接使用客户端提供的$_FILES["upload_file"]["name"]还会带来同名文件覆盖、特殊字符解析异常以及潜在路径遍历风险。若不同用户同时上传同名图片，后提交的文件会静默覆盖前者造成数据丢失。工程上应先经过basename清洗仅提取基础文件名，再用加密随机标识重新命名，同时将原始文件名仅作为元数据保存在数据库表中用于展示。

**问：在防御修复中为什么强调要把上传目录放到Web根目录之外？**

答：即使前端与服务端校验存在一时疏漏或某个第三方组件出现未知解析问题，只要上传文件不处于Web服务器的直接映射路径内，外部用户就无法通过构造URL直接触发服务端脚本解释器去执行它。结合独立的下载控制器输出文件流、设置attachment响应头以及nosniff策略，可以显著压缩上传缺陷一旦发生后的可利用面与影响半径。

**问：审计Pass-01为什么不能忽略config.php中的error_reporting？**

答：因为config.php全局设置了error_reporting(0)，这意味着服务端在运行时出现权限不足、临时文件缺失或路径非法等PHP告警都不会直接打印在页面上，只会在逻辑失败时返回笼统的上传出错提示。在本地排查问题或执行白盒验证时，需要意识到静默错误机制可能掩盖真实原因，应配合Web服务错误日志和文件权限状态综合定位问题根源。

## 七、总结

- 前端JavaScript拦截仅改善交互体验，绝不能替代服务端的独立校验逻辑。
- 审计文件上传点必须同时核查实际运行源码与展示模板，防止被差异化代码误导。
- 原始客户端文件名不得直接用于磁盘路径拼接，应统一采用随机命名与目录隔离。
- 完整的上传防护应叠加扩展名白名单、真实内容检测、重编码与执行权限禁用。

参考资料：[Upload-Labs官方项目](https://github.com/c0ny1/upload-labs)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
