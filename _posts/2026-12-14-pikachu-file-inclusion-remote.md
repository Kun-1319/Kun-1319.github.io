---
layout: post
title: Pikachu远程文件包含Writeup
date: "2026-12-14 10:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, file-inclusion, rfi, web]
---

## 一、学习环境

- 靶机：Pikachu远程文件包含
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129

## 二、题目信息

- 平台：Pikachu
- 题型：Web，远程文件包含
- 考点：远程文件包含、allow_url_include、运行时配置

## 三、解题思路

部分老旧配置允许include等函数根据传入的URL直接拉取并执行远端服务器上的脚本内容。

在PHP环境中，一旦开启远程包含相关配置且参数可控，服务端就会从外部网络取回代码并在本地上下文中执行。

## 四、解题步骤

1、确认练习场景。根据官方关卡目录找到远程文件包含，理解页面提供的功能以及需要保护的数据。

2、分析安全逻辑。检查PHP配置中allow_url_include和allow_url_fopen的默认值，并审计所有文件包含函数是否接收URL形态的外部参数。

3、设计修复验证。使用虚构数据检查修复后的预期行为。

```text
示例：传入外部URL测试标识：https://example.com/demo
预期：服务端拒绝远程地址并仅按本地白名单处理预设页面
```

4、完善防护。在php.ini中关闭allow_url_include，并在代码层杜绝任何外部URL传入包含函数。同时通过正常输入确认原功能仍可使用。本题依据公开资料整理，示例为修复验证的预期结果。

## 五、踩坑记录

1、只改代码不查运行环境。

- 现象：虽设置了局部过滤，但生产容器仍启用危险PHP配置。
- 原因：部署配置基线缺少安全检查。
- 解决：将关闭allow_url_include纳入服务器基线并定期巡检。

2、混淆本地包含与远程包含。

- 现象：以为禁用了外网域名就彻底安全。
- 原因：若仍允许动态路径拼接，本地文件包含风险依然存在。
- 解决：同时执行配置加固与代码层白名单映射。

3、缺少出站网络策略。

- 现象：服务器仍能任意访问外部地址拉取资源。
- 原因：应用所在网络未配置最小化出口控制。
- 解决：结合防火墙或出口代理限制不必要的外部请求。

## 六、问题与解答

**问：allow_url_include和allow_url_fopen有何区别？**

答：前者控制include等能否执行远程URL资源，后者控制普通文件函数能否打开远程流。

**问：关闭allow_url_include后就能防住所有包含漏洞吗？**

答：不能，仍需用白名单修复动态本地路径参数问题。

**问：如果业务确实需要获取外部数据怎么办？**

答：使用受控HTTP客户端读取纯数据并严格校验格式，禁止将其当作脚本include。

## 七、总结

- 本题要理解远程文件包含。
- 将关闭allow_url_include纳入服务器基线并定期巡检。
- 同时执行配置加固与代码层白名单映射。
- 在php.ini中关闭allow_url_include，并在代码层杜绝任何外部URL传入包含函数。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASP路径遍历防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Path_Traversal_Prevention_Cheat_Sheet.html)
