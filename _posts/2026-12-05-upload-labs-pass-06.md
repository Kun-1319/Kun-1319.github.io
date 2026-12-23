---
layout: post
title: Upload-Labs第06关黑名单缺失大小写归一Writeup
date: "2026-12-05 16:40:00 +0800"
categories: [CTF, Upload-Labs, Web]
tags: [upload-lab, file-upload, blacklist, case-sensitivity, normalization, web]
---

## 一、学习环境

- 靶机：Upload-Labs第06关黑名单缺失大小写归一（目录：`Pass-06/index.php`）
- 地址：本地phpStudy环境upload-labs靶场（`D:\phpstudy_pro\WWW\upload-labs\Pass-06`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools、VS Code

## 二、题目信息

- 平台：Upload-Labs
- 题型：Web，文件上传第06关
- 请求方式与参数：POST，核心参数为upload_file与submit
- 核心关注点：过滤链缺失strtolower且in_array默认区分大小写导致变体逃逸
- 考点：PHP数组比对大小写敏感、缺失strtolower规范化、操作系统文件系统大小写不敏感差异、白名单小写归一

## 三、解题思路

即使开发者同时把Apache与PHP的常见配置文件都补进了黑名单，只要字符规范化流水线中遗漏了任意一个关键环节，整套检查逻辑就可能瞬间失效。PHP的in_array函数默认执行区分大小写的字符串比较，而部分操作系统或Web服务在处理文件扩展名时却忽略大小写差异。Upload-Labs第06关特意抽掉了规范化链条中的strtolower步骤，用来揭示大小写处理不一致带来的典型校验绕过隐患。

Pass-06/index.php第11行定义了含五十一项条目的$deny_ext，已经同时覆盖了点htaccess和点ini（但仍未包含点php1）。对比上一关可以清楚看到，第12至16行的清洗流水线依次执行trim、deldot、strrchr、str_ireplace清除::$DATA和再次trim，唯独缺失了至关重要的strtolower($file_ext)调用。随后in_array默认区分大小写进行比对，尽管黑名单试图手工列出诸如点pHp之类的个别混合大小写样本，却不可能穷举全部大小写组合。放行后代码使用时间戳加随机数加原始大小写$file_ext拼接路径落盘。

审查字符串过滤逻辑时应逐行追踪规范化流水线并与标准检查清单对照，确认是否存在缺失小写转换、缺失空白修剪或顺序颠倒的问题。第一要对照上一关代码做精确diff，立刻定位被删除的strtolower调用行。第二要检查in_array比对双方是否处于统一大小写空间，防止一端混合大小写而另一端枚举不全。第三要结合宿主操作系统特性（例如Windows NTFS大小写不敏感与Linux区分大小写差异），评估未归一化的扩展名在落盘和解析阶段产生的实际安全后果。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Pass-06/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /upload-labs/Pass-06/index.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8
Accept-Language: zh-CN,zh;q=0.9
Content-Type: multipart/form-data; boundary=----WebKitFormBoundaryPass06Demo
Content-Length: 314
Connection: close

------WebKitFormBoundaryPass06Demo
Content-Disposition: form-data; name="upload_file"; filename="cover06.png"
Content-Type: image/png

[合法PNG文件头89504E47与无害像素数据占位]
------WebKitFormBoundaryPass06Demo
Content-Disposition: form-data; name="submit"

上传
------WebKitFormBoundaryPass06Demo--
```

在正常基线测试中上传小写扩展名cover06.png，Burp记录显示请求经POST提交至Pass-06/index.php并获得HTTP状态码200，页面img容器输出类似../upload/202612051640123456.png的随机文件名预览地址。若进一步比对大写扩展名合法图片上传结果，可见保存后的文件后缀同样保留了原样大写字母，直观证实服务端未执行小写转换。

2、输入源与前置逻辑定位。请求入口参数依然是upload_file与submit，Pass-06/index.php在确认目录存在后先对$_FILES["upload_file"]["name"]做trim和deldot清洗，然后用strrchr截取点号起的扩展名赋给$file_ext。接下来本应出现的strtolower($file_ext)被完全移除，代码直接进入str_ireplace清除::$DATA以及收尾trim，随后直接送入in_array($file_ext与$deny_ext)。由于数组本身手工掺杂了部分混合大小写字面量但未能覆盖全集，任何未落入字面量列表的等价大小写拼写都会直接放行。

3、核心汇聚点白盒审计。本关核心问题位于第14至18行的校验缺失与第20行的后缀原样拼接。首先是规范化环节缺少strtolower，使得校验空间由单一小写维度爆炸成大小写组合维度，而PHP原生in_array默认区分大小写，直接导致手工枚举失效。其次第20行生成$img_path时把未转小写的$file_ext直接拼在时间戳随机数后，导致文件落盘保留了客户端传入的大写特征。此外helper.php再次沿用旧版提示文本，既漏标了点ini也没有反映真实运行数组里的点pht与点htaccess状态。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项A：合法小写PNG图片基线
输入特征：标准小写点png扩展名与合法PNG文件头
响应观测：HTTP状态码200，落盘路径以小写点png结尾并正常渲染
安全判定：常规业务通过，符合预期

对照项B：合法大写PNG图片对照
输入特征：同样合法的PNG内容但扩展名采用大写字母PNG形式
响应观测：HTTP状态码200，落盘路径保留大写后缀未转为小写
安全判定：直接证实服务端缺失strtolower统一规范化步骤

对照项C：黑名单内小写后缀占位样本
输入特征：纯文本占位内容配合已收录的小写受限扩展名
响应观测：in_array精确匹配命中，页面提示此文件类型不允许上传
安全判定：标准小写格式可被常规拦截

对照项D：未穷举大小写组合特征分析
输入特征：非图片占位文本配合不在枚举列表内的大小写变体扩展名
响应观测：因in_array区分大小写且数组枚举不全，服务端判定放行并落盘
安全判定：在Windows等大小写不敏感环境中存在直接解析执行风险
```

5、工程级修复与安全加固。修复方案的首要动作是在任何扩展名比对之前强制执行strtolower将输入收敛至统一小写空间，同时将黑名单彻底替换为极简白名单集合（例如仅允许jpg、jpeg、png、gif小写形式）。此外，在通过finfo内容检测和图像重编码后，写入磁盘的目标文件名必须由随机UUID和服务端映射表提供的固定小写后缀组成，彻底杜绝将客户端原始大小写字符串拼入文件路径的习惯。针对底层基础设施，仍需同步关闭上传目录的脚本解析权限以形成多层冗余防护。

6、修复后回归验证。修复后回归测试应覆盖以下场景：一是上传小写与大写合法PNG、JPEG图片，验证二者均能正常保存且落盘后缀被统一标准化为小写；二是构造常见受限后缀以及多种随机大小写组合的占位文本样本提交，验证服务端均能在进入move_uploaded_file前稳定拦截；三是检查日志确认异常拒绝事件记录完整且未向upload目录写入任何非白名单文件。本文基于本地upload-labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误以为黑名单里写了pHp就能覆盖全部大小写变化。

- 现象：阅读Pass-06的51项数组时看到很多大小写夹杂的条目，便以为开发团队已经妥善考虑并解决了大小写绕过问题。
- 原因：这些混写条目仅覆盖了极少数人为想到的拼写，哪怕对于三字符扩展名也存在八种组合，手工枚举根本无法覆盖剩余组合，且依然依赖区分大小写的in_array。
- 解决：无论白名单还是黑名单都必须先统一调用strtolower处理输入再与纯小写集合比对，绝不能靠手工堆积混写字母来弥补缺失的规范化函数。

2、忽略str_ireplace的大小写不敏感特性产生混淆。

- 现象：扫读代码时看到第15行出现带有字母i的str_ireplace函数，误以为整段扩展名检查流水线都已经具备大小写无关能力。
- 原因：str_ireplace只负责忽略大小写剔除特定字符串::$DATA，并不会改变原扩展名剩余字母的大小写状态，后面的in_array依然严格区分大小写。
- 解决：审计过滤代码时要准确区分每个字符串函数的实际语义与作用域，逐行追踪变量值的变化而不要靠函数名片段做整体推断。

3、未结合操作系统文件系统特性评估后果。

- 现象：部分学习者在Linux测试环境中发现大写扩展名虽然落盘但未被Apache当作PHP解析，从而低估了缺失strtolower的严重性。
- 原因：Linux文件系统与部分正则规则默认区分大小写，而Windows本地phpStudy环境及某些正则带i标志的处理器对大小写不敏感，二者表现差异很大。
- 解决：跨平台Web应用必须按最严格的安全假设进行防御，即便目标服务器当下处于Linux环境也必须强制实施小写归一和白名单策略。

4、在辅助排查时依赖过期的helper提示文本。

- 现象：通过Pass-06/helper.php查看允许范围时误以为点ini仍被放行，实际验证发现该后缀早已被加入index.php数组。
- 原因：该靶场多关的helper.php复制了早期文案未能随代码迭代同步更新，与真实运行文件存在明显偏差。
- 解决：开展代码审计与测试用例编写时一律以真实执行的index.php源码和实测响应为准，将辅助提示视作非权威参考。

## 六、问题与解答

**问：为什么PHP的in_array函数默认行为在安全校验中容易带来隐患？**

答：因为in_array默认使用区分大小写且松散类型的比较方式，这在扩展名场景下会导致两大常见问题：第一是忘记提前转小写时无法拦截不同大小写组合；第二是在未传第三个参数true开启严格模式时，可能发生布尔值或数字等隐式类型转换意外匹配。在安全敏感的准入校验中，应当先做统一类型与大小写归一，再开启严格模式进行精确匹配。

**问：如果把黑名单换成长得更全的全组合枚举是否可以替代strtolower？**

答：完全不可取，因为扩展名每增加一个字符就会让大小写组合数翻倍，对于常见五六字符的扩展名甚至扩展名别名而言，代码体积会迅速膨胀并彻底丧失可维护性。同时这种做法没有解决未来新增格式或特殊Unicode折叠字符带来的边界问题。只需一行strtolower配合纯小写白名单就能以最低复杂度实现确定、完整且可审计的大小写一致校验。

**问：Windows和Linux在处理未规范化的混合大小写扩展名时有何本质差异？**

答：Windows使用的NTFS文件系统通常保留大小写但匹配时不区分大小写，并且Windows版Apache的某些处理器规则同样忽略大小写，因此非小写扩展名在落地后极易被当作标准脚本执行。Linux文件系统严格区分大小写，但若Nginx或Apache配置中使用了忽略大小写的FilesMatch正则，同样会出现执行风险。因此不能依赖底层OS特性替应用代码兜底。

**问：为什么推荐用服务端重生成的固定小写后缀而不是只转小写后保存原名？**

答：仅把$file_ext转小写虽然消除了大小写差异，但依然是在直接操作外部传入的字符串片段。如果前面存在编码混淆、空字节差异或非ASCII类似字母字符，仍可能潜藏边界风险。在白名单校验通过后直接根据服务端内置字典（例如PNG类型对应固定字符串点png）重新生成最终路径，可以把不可信用户输入完全隔绝在磁盘文件系统操作之外。

**问：如何在团队代码规范和CI流程中避免类似漏写strtolower的失误？**

答：最好的方法是将文件上传校验抽象为公司级公共安全组件或统一工具类，禁止各个业务接口自行复制粘贴分散的trim、strrchr、strtolower逻辑。同时配套自动化安全回归测试用例，在每次构建时自动使用合法大小写变体、非法后缀组合以及畸形命名占位样本执行断言测试，确保任何人为删改规范化步骤的提交都会在合入前被立刻拦截。

## 七、总结

- PHP的in_array默认区分大小写，缺失strtolower会使黑名单枚举瞬间失效。
- str_ireplace仅作用于特定子串移除，不能替代整体扩展名的小写归一化。
- 不要依赖Windows与Linux的大小写差异做安全假设，应用层必须统一归一。
- 公共上传校验组件配合自动化回归测试能有效防止关键清洗步骤被误删。

参考资料：[Upload-Labs官方项目](https://github.com/c0ny1/upload-labs)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
