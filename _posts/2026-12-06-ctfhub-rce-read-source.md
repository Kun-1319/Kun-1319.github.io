---
layout: post
title: CTFHub读取源代码Writeup
date: "2026-12-06 20:00:00 +0800"
categories: [CTF, CTFHub, Web]
tags: [ctfhub, rce, web]
---

## 一、学习环境

- 靶机：CTFHub技能树RCE读取源代码
- 地址：http://challenge-07c0eecc6c92628d.sandbox.ctfhub.com:10800
- 本地环境：OWASP BWA，192.168.216.129

## 二、题目信息

- 平台：CTFHub
- 题型：Web，文件包含
- 考点：php://filter、base64编码读取

## 三、解题思路

页面提示flag在`/flag`，但没有直接读取的入口，只能用file参数包含。

直接包含会当php解析，读不到源码；php://filter可以给数据流套一层编码，先转base64再输出，等于把文件原文带出来。

## 四、解题步骤

1、确认file参数可控。传`?file=php://filter/convert.base64-encode/resource=index.php`，拿到页面源码的base64。

2、本地解码，看到源码里也写着flag在/flag。

3、把resource换成目标文件：

```
http://靶机/?file=php://filter/convert.base64-encode/resource=/flag
```

4、响应前半段是base64串，解码即得ctfhub{...}，提交。

## 五、踩坑记录

**坑一：直接包含看到空白**

现象：file写成/flag，页面什么都没输出。

原因：文件被当php执行，普通文本不产生输出。

解决：加php://filter编码层，让内容以base64形式带出来。

**坑二：base64串被尾部HTML污染**

现象：解码失败。

原因：页面在内容后面还输出了hr和提示文字。

解决：按hr截断，只取前半段再解码。

**坑三：resource写相对路径找不到**

现象：读index.php成功，读flag失败。

原因：工作目录不同，相对路径指错位置。

解决：用绝对路径。

## 六、问题与解答

**问：php://filter是什么。**

答：PHP的流包装器，能在读取文件时套上过滤器，常用convert.base64-encode把二进制或源码安全输出。

**问：为什么不能直接include读源码。**

答：include会执行php代码，源码不会原样出现，只有编码后的数据流才能保留原文。

**问：还能读哪些文件。**

答：只要权限允许，系统文件、配置文件、源码都能读，常见的有/etc/passwd和各类conf。

## 七、总结

1、读源码优先用php://filter加base64。
2、resource用绝对路径，避免目录差异。
3、解码时注意剥离页面尾部内容。
4、页面提示的位置就是目标，别乱猜。
