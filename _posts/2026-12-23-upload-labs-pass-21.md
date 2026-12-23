---
layout: post
title: Upload-Labs第21关数组类型混淆与索引错位审计Writeup
date: "2026-12-23 16:20:00 +0800"
categories: [CTF, Upload-Labs, Web]
tags: [upload-lab, file-upload, array-confusion, end-reset, allowlist, web]
---

## 一、学习环境

- 靶机：Upload-Labs第21关数组类型混淆与索引错位审计（目录：`Pass-21/index.php`）
- 地址：本地phpStudy环境upload-labs靶场（`D:\phpstudy_pro\WWW\upload-labs\Pass-21`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、VS Code代码审计

## 二、题目信息

- 平台：Upload-Labs
- 题型：Web，文件上传第21关
- 请求方式与参数：POST（multipart/form-data），核心参数为`upload_file`（上传文件字段）、`save_name`（可被提交为数组结构的表单字段）与`submit`（触发标志）
- 核心关注点：`is_array($file)`分支跳过归一化、`end($file)`校验与`$file[count($file)-1]`拼接错位
- 考点：PHP关联/稀疏数组特性、类型混淆跳过`strtolower`/`explode`、`end()`与`count()-1`索引不一致与缺失`basename()`

## 三、解题思路

Pass-21是Upload-Labs的压轴关卡（在本地`helper.php`中仍保留着历史提示`Pass-20来源于CTF，请审计代码`），它把常见的前置防御手段几乎都写上了：MIME白名单、`strtolower()`大小写归一化、点号拆分以及严格的扩展名白名单`array("jpg","png","gif")`。表面看这是一道非常扎实的防线，但只要从PHP底层数据结构与弱类型特性切入审计，就会立刻发现`save_name`参数缺乏`is_string()`类型约束，引发了经典的数组类型混淆与`end()`/`count()-1`索引错位缺陷。

当表单提交后，源码先判断`$_FILES["upload_file"]`非空，随后检查客户端请求头`$_FILES["upload_file"]["type"]`是否位于`array("image/jpeg","image/png","image/gif")`之中。第20行决定文件名来源：若`$_POST["save_name"]`为空则取原始上传文件名，否则直接取`$_POST["save_name"]`赋值给`$file`。第21行是漏洞起点：`is_array($file)`的取反分支仅在非数组时才执行`explode(".", strtolower($file))`。在PHP表单解析规则中，客户端可以把同名字段构造为数组提交，从而直接跳过`strtolower()`与`explode()`。随后第25行用`$ext = end($file)`校验最后一个元素是否在允许后缀白名单内，但第30行拼装最终文件名时却写成了`reset($file) . "." . $file[count($file) - 1]`。由于PHP数组本质上是有序哈希表而非连续零索引数组，当数组下标存在跳跃或缺失时，`end($file)`与`$file[count($file)-1]`指向完全不同的槽位。

审计此类源自CTF与复杂业务逻辑的PHP代码时，应保持对“输入数据类型”和“集合取值语义”的高度敏感。第一，检查所有读取`$_POST`或`$_GET`的代码是否强制验证了标量类型（例如`is_string()`），防止表单数组化输入绕过字符串处理分支。第二，排查同一数组对象在“校验点”与“使用点”是否使用了不同的索引或指针函数（如`end()`对阵`$arr[count($arr)-1]`、`key()`对阵顺序下标），验证稀疏键值或关联键值下两者的一致性。第三，检查`reset($file)`拼入`$img_path = UPLOAD_PATH . "/" . $file_name`前是否缺失`basename()`与字符白名单约束。第四，核查`$is_upload`、`$msg`变量初始化作用域、`empty()`对字符串`"0"`的误判，以及缺失真实文件内容检查等问题。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Pass-21/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /upload-labs/Pass-21/index.php HTTP/1.1
Host: 192.168.216.129
Content-Type: multipart/form-data; boundary=----WebKitFormBoundaryPass21
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Connection: close

------WebKitFormBoundaryPass21
Content-Disposition: form-data; name="upload_file"; filename="cover.jpg"
Content-Type: image/jpeg

[binary JPEG image content]
------WebKitFormBoundaryPass21
Content-Disposition: form-data; name="save_name"

upload-20.jpg
------WebKitFormBoundaryPass21
Content-Disposition: form-data; name="submit"

上传
------WebKitFormBoundaryPass21--
```

正常以字符串提交`save_name=upload-20.jpg`且MIME头为`image/jpeg`时，`$file`不是数组，被转为小写并按点号拆分为连续索引数组`[0 => "upload-20", 1 => "jpg"]`。此时`end($file)`、`reset($file)`与`$file[count($file)-1]`彼此严格吻合，最终拼接出`../upload/upload-20.jpg`并提示文件上传成功。值得注意的是，若提交了`save_name`为其他正常多段字符串（如`a.b.jpg`），由于第30行仅取`reset($file)`与末位元素，中间段会被静默丢弃并变为`a.jpg`。另外页面默认文本框值为`upload-20.jpg`，与`helper.php`历史编号保持一致。

2、输入源与前置逻辑定位。沿第15至32行追踪输入与数据类型转换链路，可以看到三处关键薄弱点。第一，第15至16行的MIME检查仅依赖客户端请求头`$_FILES["upload_file"]["type"]`，无法证实上传内容真是图片。第二，第20行`empty($_POST["save_name"])`不仅会把未传值和空串视为默认，还会把合法字符串`"0"`判定为空，更关键的是它既接受字符串也放行非空数组。第三，第21行的非数组判断分支不仅没有拒绝意外数组输入，反而主动包容了数组并直接跳过`strtolower()`和`explode()`，把未归一化的数组结构直接送入后续核心安全判断。

3、核心汇聚点白盒审计。第25至32行是PHP语言特性误用导致安全防线瓦解的教科书案例。第一，`end($file)`取出的是内部指针移动到末尾元素后的“值”，完全取决于元素插入顺序而与键名无关。第二，`$file[count($file) - 1]`则是按当前数组元素总数减一作为整型键去哈希表中查值。只要输入是稀疏数组、非连续数字键或关联键，`end($file)`校验到的合法图片后缀与`$file[count($file)-1]`拼出的最终后缀就可能彻底分离；若对应整数键根本不存在，在`error_reporting(0)`下该位置还会安静地变成空字符串，导致输出以点号结尾的文件名并产生解析差异。第三，第30行直接把`reset($file)`作为文件名前缀拼入`UPLOAD_PATH . "/" . $file_name`，没有调用`basename()`、没有过滤目录分隔符或相对引用，也没有限制前缀长度，叠加路径穿越风险。第四，第11至12行将`$is_upload`与`$msg`初始化放在`if(file_exists(UPLOAD_PATH))`之内，若目录不存在则导致变量未定义。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[核心对比] 连续索引数组对阵非连续或稀疏数组取值差异（概念级）
  场景1: 正常字符串经explode按点号拆分生成
    数组键结构          : 0与1（严格连续递增）
    count($file) - 1    : 1
    end($file)          : 返回键1的值（校验通过）
    $file[count-1]      : 返回键1的值（与校验一致）

  场景2: 客户端直接传入非连续键或关联键数组
    非数组判断分支      : 条件为false，跳过strtolower与explode
    end($file)          : 按插入顺序取最末元素（可能为白名单合法值）
    $file[count-1]      : 按整型键名查表（可能命中不同元素或未定义空值）
    风险结果            : 校验对象与实际拼接落盘对象发生分离

  场景3: 数组首元素reset($file)含路径语义字符
    代码处置            : 直接与UPLOAD_PATH拼接且未执行basename()
    风险结果            : 存在路径遍历与非预期目录写入隐患

[其他代码审计发现]
  MIME检测   : 仅依赖客户端请求头，缺少finfo检测与重编码
  变量作用域 : $is_upload与$msg在file_exists分支内初始化
  历史编号   : helper.php提示文字保留Pass-20历史称谓
  冗余引入   : 顶部include引入common.php实际未使用
```

5、工程级修复与安全加固。修复Pass-21需要从输入类型契约、单一事实来源、内容验证与路径隔离四方面同时入手。第一，对所有外部标量参数执行显式类型断言，例如仅接受`isset($_POST["save_name"]) && is_string($_POST["save_name"])`，遇到数组或超长输入直接拒绝并返回统一错误提示。第二，遵守“校验对象与使用对象严格同一”的原则：一旦通过白名单检查得到了合法后缀变量`$ext`，最终文件名必须直接复用经过验证的同一个变量`$ext`（而不是重新用`count($file)-1`二次索引）。第三，物理存储绝不沿用客户端提交的`save_name`或`reset($file)`前缀，统一使用`bin2hex(random_bytes(16))`生成高熵随机名，再拼接经服务端白名单映射后的固定小写后缀。第四，淘汰对客户端MIME头的单点信任，改为`finfo_file()`、`getimagesize()`及完整图像重编码净化，并将文件存放在Web根目录外或独立静态域，同时规范初始化`$is_upload`与`$msg`变量。

6、修复后回归验证。回归验证应覆盖类型混淆、正常业务与纵深防线三个维度。第一，向接口提交数组格式的`save_name`参数，确认服务端立即识别为非法类型并拒绝处理，不再跳过规范化逻辑。第二，验证正常字符串请求（含多段名与合规大小写扩展名）以及未传`save_name`时的默认上传均可成功处理，且最终文件严格使用服务端高熵随机名与唯一验证后的白名单后缀。第三，验证伪造MIME头的非图片文件被真实内容检测与重编码流程拦截，且日志留有清晰错误分类。第四，测试`UPLOAD_PATH`缺失或不可写场景，确认`$is_upload`与`$msg`已正确初始化且前端只输出安全提示，不暴露内部路径与堆栈。本文基于本地upload-labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、未对POST参数执行is_string类型校验。

- 现象：以为表单`<input type="text">`只会传回字符串，忽略了客户端可构造数组提交。
- 原因：PHP自动把带中括号的表单字段名解析为关联或索引数组，非数组分支反而默许了异常类型流入。
- 解决：在入口处强制校验`is_string()`与最大长度，对非标量输入直接采取快速失败策略并拒绝请求。

2、校验使用end()而拼接使用count()-1造成不一致。

- 现象：代码看起来既用了`end()`校验又取了最后一个元素拼接，审查时极易当成等价操作。
- 原因：PHP数组是保持插入顺序的哈希表而非连续数组，当键名跳跃或非数字时两者会指向不同元素甚至空值。
- 解决：始终遵循单一事实来源原则，验证得到`$ext`后直接使用该变量参与后续拼接，杜绝二次取下标。

3、只关注末尾扩展名而漏掉reset($file)路径拼接风险。

- 现象：将注意力全部集中在后缀白名单，忽视了前半段文件名直接拼入上传目录。
- 原因：第30行未对`reset($file)`执行`basename()`或安全字符白名单过滤，可携入目录分隔语义。
- 解决：抛弃用户可控前缀，统一由服务端生成随机物理文件名并将用户展示名单独存库管理。

4、误信客户端MIME头并忽视变量初始化位置。

- 现象：虽然写了MIME白名单，却未读取临时文件真实类型，且目录异常时变量未定义。
- 原因：`$_FILES["upload_file"]["type"]`由浏览器报文声明可随意篡改，变量初始化嵌套在`if`分支内部。
- 解决：前置初始化状态变量，并采用`finfo`、图像重编码与存储隔离代替单一客户端请求头检查。

## 六、问题与解答

**问：为什么PHP中的end($file)和$file[count($file)-1]不等价？**

答：因为PHP的数组底层是有序哈希映射，而不是像C语言那样要求下标从0开始连续排布的线性内存块。只有当数组确实由`explode()`等函数生成且未经删改时，键名才恰好是`0..count-1`。如果数组由外部表单以跳跃整型键或字符串键直接构造，`end()`返回的是按插入顺序排在最后的那个元素的值，而`$file[count($file)-1]`则会按整数键名去查表，两者可能取出完全不同的数据，甚至查不到键而返回空值。

**问：为什么Pass-21源码里的非数组判断分支被认为是典型设计错误？**

答：安全编程应采用“白名单式类型约束”，即只接受明确预期的数据类型并拒绝其余一切形态。源码作者在遇到非数组输入时才执行`strtolower()`与`explode()`，遇到数组时却直接放行并认为它“已经拆好了”，既没有验证数组内每个元素是否为字符串，也没有做小写规范化与键名重排（如`array_values`）。正确的做法是直接用`is_string()`拒绝数组形态的`save_name`。

**问：遵循单一事实来源原则具体可以避免Pass-21中的哪类漏洞？**

答：单一事实来源（Single Source of Truth）要求校验过的数据和实际送入汇聚点使用的数据必须是同一个不可变变量。如果在Pass-21中严格校验完`$ext`在白名单内，且最终落盘直接使用`$random_name . "." . $ext`，而不是重新回原数组执行`$file[count($file)-1]`，那么就算索引计算方式再复杂，也不会出现“检查的是合法后缀、落地的却是另一个值”这种检查与使用分离的漏洞。

**问：为什么Pass-21在传入合法多段文件名时会丢失中间名称部分？**

答：当用户上传或提交类似`report.v2.jpg`的普通文件名时，`explode(".", strtolower($file))`会把它切成包含三个元素的数组，但第30行拼装逻辑写的是`reset($file) . "." . $file[count($file)-1]`，只取了首元素与末元素，中间的`v2`被直接舍弃变成了`report.jpg`。这不仅可能导致业务逻辑上的重名覆盖，也进一步说明直接用拆分数组再重组的方式处理文件名极易引入意外副作用。

**问：从Pass-15到Pass-21我们可以总结出哪些核心上传防护原则？**

答：纵观后七关真实源码，可以看到单一技巧防护均存在盲区：Pass-15/16说明头部识别不等于内容净化，Pass-17说明二次渲染前落地与弱随机命名仍留隐患，Pass-18/19暴露了非原子操作导致的TOCTOU竞争窗口与旧组件契约错位，Pass-20/21揭示了可控路径与弱类型数组解析差异。成熟方案必须把校验前置在私有区、坚持严格类型与白名单映射、执行内容重编码、使用高熵随机名并将文件隔离在无执行权限的存储域中。

## 七、总结

- 处理HTTP输入时必须显式校验`is_string()`等标量类型，绝不放任表单数组绕过归一化分支。
- 在PHP中`end()`与`$arr[count($arr)-1]`语义并不等价，校验值与拼接值必须保持单一事实来源。
- 结合前序关卡可见：内容识别、重编码、时序原子性、路径边界与类型安全缺一不可。
- 面向生产环境的最优解始终是“私有区校验净化 + 高熵随机物理命名 + 独立非执行存储域 + 响应头约束”。

参考资料：[Upload-Labs官方项目](https://github.com/c0ny1/upload-labs)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
