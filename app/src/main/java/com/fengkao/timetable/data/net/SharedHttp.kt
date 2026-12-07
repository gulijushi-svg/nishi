package com.fengkao.timetable.data.net

import okhttp3.OkHttpClient

/**
 * 全 App 共用的 OkHttp 根客户端。
 *
 * 各业务（教务、学习通、饮水、洗衣、电费、检查更新）仍然用 `SharedHttp.base.newBuilder()`
 * 配置各自的超时、Cookie 与拦截器，但共享同一个连接池、线程池（Dispatcher）和 DNS 缓存，
 * 避免原来 6 个以上独立客户端各开一套线程与连接。
 */
object SharedHttp {
    val base: OkHttpClient by lazy { OkHttpClient() }
}
