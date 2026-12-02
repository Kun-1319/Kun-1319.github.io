---
layout: post
title: DVWA 联合注入实战
date: "2026-12-02 18:13:00 +0800"
categories: [课外拓展, MySQL, Web安全]
tags: [dvwa, burp, sql-injection, union]
---

## 一、学习环境

- 攻击机：Kali Linux，账号 kali / kali
- 靶机：OWASP Broken Web Apps v1.2，地址 192.168.216.129
- 靶站：DVWA v1.8，入口 http://192.168.216.129/dvwa/
- 登录：admin / admin，Security Level 为 low
- 工具：Burp Suite Community Edition

## 二、今日目标

把终端里练熟的 union 拼接搬到真实网页上：抓包定位注入点，数出列数，找回显位，逐层取出库名、表名、字段名和账号密码。

## 三、Burp 的代理链路

平时浏览器直接请求靶机，现在中间插一层 Burp：

```
浏览器 → 127.0.0.1:8080 → 192.168.216.129
```

Burp 默认在 127.0.0.1 的 8080 端口等请求，浏览器必须把代理指向它，否则抓不到任何东西。

最省事的做法是在 Burp 里点 Open browser，它自带的浏览器已经配好代理。手动配置也可以：Firefox 设置里找到 Network Settings，选手动代理，HTTP Proxy 填 127.0.0.1，端口 8080，同时勾选为 HTTPS 也使用。

拦截开关 Intercept is on 时请求会被扣住，页面一直转圈，这是正常现象。逐条点 Forward 放行，或者切到 off 让它自动通过，记录照样会进历史。

## 四、Repeater 的意义

抓到请求后右键 Send to Repeater，那里是一张草稿纸：左边是请求原文，改一个字点 Send，右边立刻给出原始响应。

浏览器做不到的四件事：

- POST 请求的请求体改不了
- Cookie、Referer、User-Agent 这些头改不了
- 编码没法精细控制，浏览器会自动重新编码
- 没法批量重放，改二十次要重新输入二十次

## 五、定位注入点

先看后台原本执行的语句长什么样：

```
select first_name, last_name from users where user_id = 1
```

id 的值被拿去做比较，如果把 id 改成一个英文单引号，语句的引号配对就被破坏，服务器返回：

```
You have an error in your SQL syntax
```

出现这条报错说明两件事：输入没有被过滤，直接进了 SQL；语法错误能被看到。注入点成立。

本文所有 payload 里的 {Q} 都代表一个英文单引号字符，写它是因为它闭合原查询的引号，绕不开。

## 六、数数列数

union 要求两边列数相同，所以先要知道后台查询有几列。

方法：让数据库按第 N 列排序，N 超过真实列数就找不到那一列，于是报错。

```
id=1{Q}+order+by+1--+-
id=1{Q}+order+by+2--+-
id=1{Q}+order+by+3--+-
```

实测 1 和 2 正常，3 报 Unknown column，所以后台是 2 列。

两个细节：

- URL 里不能直接写空格，要用加号代替。网页表单输入框里则要敲真正的空格，加号会被当字符传过去
- 结尾的两个减号是注释符，把引号后面残留的部分注释掉，语句才合法，后面再跟一个减号或空格是为了让它生效

## 七、找可见回显位

知道有 2 列后，先塞数字占位：

```
1{Q} union select 1,2-- -
```

页面出现两行，一行是原有的 admin，另一行显示 1 和 2。数字露出来的位置就是回显位，以后要查的东西都塞进这两个位置。

为什么必须先做这步：真实网站常常只显示其中一列，另一列被后端逻辑吞掉。不先确认，你塞进去的函数可能落在看不见的位置。

## 八、查库名与账号

```
1{Q} union select database(),user()-- -
```

返回 dvwa 和 dvwa@localhost。

库名说明当前连的是哪个库，之后的查询都限定在这个范围内。账号说明网页连数据库用的是什么身份，权限多大。

## 九、查表名

```
1{Q} union select 1,group_concat(table_name) from information_schema.tables where table_schema="dvwa"-- -
```

返回 guestbook,users。

group_concat 把多行结果压成一行、用逗号连接。回显位只有一行的高度，直接查会返回多行，后面的行看不见。

## 十、查字段名

```
1{Q} union select 1,group_concat(column_name) from information_schema.columns where table_schema="dvwa" and table_name="users"-- -
```

返回 user_id,first_name,last_name,user,password,avatar。

两个条件缺一不可：table_schema 锁定库，table_name 锁定表。少写后者会把其他表的字段一起混进来。

顺带一提，如果把表名写错，比如多打一个字母，结果不会报错，只是那栏空白。空结果说明条件没匹配上，报错才说明语法有问题。

## 十一、取数据

```
1{Q} union select user,password from users-- -
```

返回五个账号和对应的 32 位哈希。

password 字段存的是 MD5 摘要，不是明文。MD5 是单向的，不能反算，但可以拿字典里每个词各算一次，比对结果。

用一份很小的常见词字典就能全部撞开：

- admin 对应 admin
- gordonb 对应 abc123
- 1337 对应 charley
- pablo 对应 letmein
- smithy 对应 password
- user 对应 user

真实场景要用 hashcat 配大字典，每秒几亿次，弱口令几分钟出结果。

## 十二、整条链的顺序

- 单引号确认能注入
- order by 数出列数
- union select 数字找回显位
- database 和 user 确认库与账号
- tables 目录取表名
- columns 目录取字段名
- 按字段名取数据
- 哈希转明文

少任何一步，后面都写不对。

## 十三、踩过的坑

1. 把整条查询串连同参数名和 Submit 一起填进输入框，参数名被当成数据传进去，页面报错
2. 输入框里用加号代替空格，加号被当字符传到数据库，报语法错
3. 函数写成 databases，MySQL 没有这个函数，报 FUNCTION does not exist，正确写法是 database
4. 表名多打一个字母，结果空白而不是报错
5. order by 后面只写 desc 不写列号，语法错
6. 浏览器看不到明文结果，是因为 Burp 响应区默认显示原始代码，要切到 Render 或者搜关键字段

## 十四、下一步

- 用 sqlmap 跑同一个点，和手工结果对照，看工具省了哪些步骤、又在哪一步露馅
- 进入盲注：没有回显时如何用真假页面和延迟时间一位一位取出数据
