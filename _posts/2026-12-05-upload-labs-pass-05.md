---
layout: post
title: Upload-Labs第05关黑名单遗漏用户配置Writeup
date: "2026-12-05 16:20:00 +0800"
categories: [CTF, Upload-Labs, Web]
tags: [upload-lab, file-upload, blacklist, user-ini, server-config, web]
---

## 一、学习环境

- 靶机：Upload-Labs第05关黑名单遗漏用户配置（目录：`Pass-05/index.php`）
- 地址：本地phpStudy环境upload-labs靶场（`D:\phpstudy_pro\WWW\upload-labs\Pass-05`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools、VS Code

## 二、题目信息

- 平台：Upload-Labs
- 题型：Web，文件上传第05关
- 请求方式与参数：POST，核心参数为upload_file与submit
- 核心关注点：黑名单新增htaccess但移除ini导致PHP用户级配置文件可落盘
- 考点：黑名单遗漏user.ini配置文件、CGI与FastCGI配置机制、同目录已有PHP文件放大效应、白名单防御

## 三、解题思路

修补了Apache分布式配置文件缺口后，开发者常误以为服务器配置层风险已经清零，却忽略了PHP自身针对CGI和FastCGI模式提供的用户级目录配置机制。只要特定运行条件满足，该类配置文件就能在所在目录影响所有现存PHP脚本的预处理行为。Upload-Labs第05关通过补上点htaccess同时移出点ini的对照设计，深刻揭示了打补丁式黑名单此消彼长的维护困境。

Pass-05/index.php第11行定义的$deny_ext共含五十项元素，相较上一关补入了点htaccess，却移除了点ini以及点php1和点pHp1。规范化步骤依旧保持六步顺序不变，先执行trim、deldot、strrchr、strtolower、str_ireplace清除::$DATA再执行末尾trim，随后进行in_array比对。落盘逻辑同样取消了随机重命名，直接把清洗后的$file_name拼接到UPLOAD_PATH后调用move_uploaded_file。值得注意的是helper.php特别提示上传目录存在readme.php文件，提醒审计人员关注同目录下既有可执行脚本与用户配置文件组合后带来的运行期影响。

审查此类关卡时不能孤立看单段上传脚本，必须同步检查upload目录中的现有资产与PHP运行时配置。首先对比Pass-04与Pass-05的黑名单差异，精准识别被移出的点ini与点php1等项。其次核查目标环境php.ini中的user_ini.filename设置及PHP运行模式是否为CGI或FastCGI，判断用户配置文件是否具备加载条件。最后列举UPLOAD_PATH目录内是否预置了可被直接访问的PHP文件，结合未重命名特征评估整体配置影响半径。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Pass-05/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /upload-labs/Pass-05/index.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8
Accept-Language: zh-CN,zh;q=0.9
Content-Type: multipart/form-data; boundary=----WebKitFormBoundaryPass05Demo
Content-Length: 314
Connection: close

------WebKitFormBoundaryPass05Demo
Content-Disposition: form-data; name="upload_file"; filename="photo05.gif"
Content-Type: image/gif

[合法GIF文件头GIF89a与无害像素数据占位]
------WebKitFormBoundaryPass05Demo
Content-Disposition: form-data; name="submit"

上传
------WebKitFormBoundaryPass05Demo--
```

捕获Pass-05正常GIF上传请求后，服务端返回HTTP状态码200并在img节点内渲染../upload/photo05.gif，说明上传目录可正常写入且继续沿用用户提交的原始文件名。检查本地D:\phpstudy_pro\WWW\upload-labs\upload目录还能确认该处确实预先放置了readme.php文件，与helper.php中的提示完全一致。

2、输入源与前置逻辑定位。数据入口与前几关一致，来自form表单中upload_file文件控件与submit按钮，经Pass-05/index.php确认UPLOAD_PATH目录存在后开始提取$_FILES["upload_file"]["name"]。变量$file_name依次调用trim与deldot处理，提取出的$file_ext再经过strtolower、str_ireplace与trim净化后与50项$deny_ext进行匹配。在辅助提示侧，helper.php仅输出一句话告知上传目录存在readme.php，把注意力从单纯上传文件转移到同目录PHP执行上下文上。

3、核心汇聚点白盒审计。汇聚点缺陷集中在三处：第一是$deny_ext在补入点htaccess的同时反而漏掉了点ini，且一并缺少了点php1与点pHp1，呈现出典型的人工维护回退现象；第二是文件落盘第21行仍直接拼接$file_name而未做随机重命名，使得用户级配置文件可以精确固定名称落入upload目录；第三是upload目录自身混杂了静态资源与可执行脚本readme.php，在CGI或FastCGI部署模式下若启用user_ini.filename，目录配置可改变同级PHP脚本的默认加载指令与运行行为。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项A：合法GIF图片基线
输入特征：标准GIF后缀与image/gif请求头及合法文件头
响应观测：HTTP状态码200，页面按原始名称photo05.gif输出预览标签
安全判定：基础上传可用，保留原名特征明显

对照项B：Apache配置文件名对照样本
输入特征：提交上一关遗漏的点htaccess占位名称核验修复状态
响应观测：已命中50项黑名单数组，页面返回此文件类型不允许上传
安全判定：说明本关确实针对上一关缺口做了定向黑名单补丁

对照项C：用户级配置文件特征分析
输入特征：理论对照点ini后缀与同目录readme.php存在关系
响应观测：因点ini被移出数组且未重命名，配置文本可按固定名称落盘
安全判定：在FastCGI且启用user_ini机制的环境下具备改变PHP运行配置风险

对照项D：缓存生效与环境差异核验
输入特征：对比Apache模块模式与FastCGI模式下的user_ini加载行为
响应观测：模块模式通常忽略用户配置文件，FastCGI模式按缓存周期加载
安全判定：缺口实际危害高度依赖PHP运行架构及缓存周期配置
```

5、工程级修复与安全加固。根治此类补丁回退式漏洞应立即摒弃黑名单维护模式，全面改用最小集合的白名单策略并实施自动化单元测试防止回归。具体修复应包括：严格校验扩展名仅允许业务必需图片格式、使用finfo验证真实文件MIME并执行图像重编码、强制用加密随机UUID加白名单后缀重命名以杜绝固定特殊文件名落地。同时在架构与运维层面，必须将所有用户上传静态资源移出包含业务PHP脚本的目录，在php.ini中按需将user_ini.filename置空以关闭目录级配置覆盖，并彻底禁止上传目录执行任何服务端脚本。

6、修复后回归验证。加固完成后应进行以下回归核查：先用正常PNG、JPEG与GIF验证业务上传和随机命名；再针对点htaccess、点ini、点php1等历史易漏扩展名逐一提交占位样本，确保全部返回拒绝提示且目标目录无新增异常文件；最后检查生产与测试环境的upload目录确保已移除无关PHP脚本且php.ini相关安全参数处于合规状态。本文基于本地upload-labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、未做版本对比忽视黑名单补丁产生的回归遗漏。

- 现象：看到Pass-05修复了点htaccess就默认它比Pass-04更安全，未察觉数组同时把点ini与点php1移除了。
- 原因：手工复制粘贴长黑名单数组很容易在修复新项时误删旧项，这种隐蔽回归在缺少自动化测试时极难靠肉眼快速发现。
- 解决：审计相邻版本或重构代码时建议使用文件diff工具逐项比对拦截集合，更根本的做法是用极简且易评审的白名单集合替代长列表。

2、误将Apache模块模式与FastCGI行为混为一谈。

- 现象：在本地默认mod_php环境中测试发现用户配置文件似乎毫无反应，于是误判Pass-05没有实际风险。
- 原因：PHP用户级配置文件机制主要服务于CGI与FastCGI运行模式（例如php-cgi或php-fpm），Apache内置模块模式默认不解析该配置，且存在user_ini.cache_ttl缓存延迟。
- 解决：排查配置类风险时应先调用运行环境信息确认SAPI模式与user_ini相关指令，同时记住即便当前SAPI不触发，应用层放行配置文件依然属于高危缺陷。

3、忽略上传目录中遗留的readme.php等辅助脚本。

- 现象：只关注如何阻止上传PHP文件，认为只要upload目录没有新脚本落地就能万无一失，忽略了原本就躺在该目录里的PHP文件。
- 原因：用户级目录配置需要依附同目录或子目录中已存在的正常PHP脚本触发加载，upload/readme.php正是这种动静混放架构下的潜在触发锚点。
- 解决：严格贯彻动静分离原则，定期盘点并清理上传存储目录，确保其中绝不存放任何业务PHP脚本、测试脚本或安装残留文件。

4、未注意Helper提示信息不再罗列黑名单内容。

- 现象：点击提示按钮后未看到常见的禁止后缀列表，反而只看到一句关于readme.php的说明，一度以为提示接口报错。
- 原因：Pass-05/helper.php专门设计用来引导学习者注意到同目录PHP脚本与配置加载的关联关系，并未重复输出黑名单字符串。
- 解决：遇到提示信息简略时直接查阅目标Pass-05/index.php源码与upload目录结构，全面掌握代码约束与运行环境上下文。

## 六、问题与解答

**问：为什么说PHP用户级配置文件机制与upload目录动静混放会形成放大效应？**

答：用户级配置文件本身并不会直接像脚本那样被单独访问执行，它需要在PHP引擎处理同一目录下的某个正常PHP脚本时才会被一并读取并应用配置指令。如果上传目录实现严格动静分离且没有任何可执行PHP文件，该配置就失去了触发锚点；而一旦混放了类似readme.php这样的既有脚本，原本孤立的配置写入缺陷就会立即产生联动影响。

**问：黑名单在日常迭代维护中为什么极易发生像Pass-05这样的回归漏洞？**

答：因为长黑名单通常包含数十个缺乏清晰分组语义的字符串字面量，开发者在紧急修复某一个漏洞项时很容易通过手工编辑或复制历史分支代码引入误删与覆盖。如果代码库缺乏针对禁用清单的自动化回归测试，漏掉某个不常见的扩展名很难在普通功能测试中暴露出来。改用几项核心元素构成的白名单不仅大幅减少认知负担，也便于长期稳定审计。

**问：在FastCGI架构下运维团队应该如何加固user_ini相关配置项？**

答：在不需要客户或开发者按目录自定义PHP参数的生产环境中，建议直接在全局php.ini里将user_ini.filename设置为空字符串，这样PHP解释器会彻底跳过每请求对应的目录配置查找，既消除安全风险又降低磁盘I/O开销。如果确有个别遗留站点依赖此功能，也应确保所有用户可写上传目录均处于独立静态路径且严禁出现任何PHP执行入口。

**问：Pass-05源码中既然已经保留了deldot与trim为何还存在文件命名风险？**

答：deldot与trim只能剔除文件名末尾多余的点号和首尾空白字符，防止简单变体逃逸匹配，它们既不会改变文件本身所代表的扩展名语义，也无法阻止合法格式的系统配置文件名通过未收录它的黑名单。此外本关依然缺失重命名逻辑，保留原始名称使得任意特殊文件名都可以确定性地落盘，因此仅依靠字符串清洗函数无法形成有效安全边界。

**问：为什么在安全测试和整改中要特别关注SAPI运行模式差异？**

答：PHP应用既可以运行在Apache模块模式，也可以运行在CGI、FastCGI或PHP-FPM等架构下，不同模式对环境变量、配置文件、解析顺序与权限隔离的处理存在明显区别。如果测试环境与生产环境的SAPI不一致，很容易出现本地复现失败但线上却可被触发的误判情况。建立与生产保持一致的基线环境并在代码层坚持防御性编程是规避此类盲区的关键。

## 七、总结

- 长黑名单打补丁极易引入新项修复而旧项被误删的回归漏洞。
- PHP用户级配置文件风险依赖FastCGI模式与同目录既有可执行脚本触发。
- 静态上传目录必须坚持动静分离原则，严禁混放readme.php等业务脚本。
- 白名单校验、随机重命名与关闭user_ini.filename共同构成稳固防线。

参考资料：[Upload-Labs官方项目](https://github.com/c0ny1/upload-labs)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
