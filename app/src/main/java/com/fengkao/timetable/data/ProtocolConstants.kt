package com.fengkao.timetable.data

/**
 * 第三方客户端协议常量集中声明。
 *
 * 这些值来自对应官方客户端公开协议，仅用于请求签名或登录表单编码，
 * 并非本应用的私钥或用户凭据，无法由本仓库自行轮换。
 */
internal object ProtocolConstants {
    /** 胖乖生活（洗衣）Android 客户端接口签名常量。 */
    const val WASH_APP_SECRET = "nFU9pbG8YQoAe1kFh+E7eyrdlSLglwEJeA0wwHB1j5o="
    const val WASH_CHANNEL = "android_app"
    const val WASH_VERSION = "1.60.3"

    /** 学习通网页端 fanyalogin 登录表单 AES-128-CBC 固定 key/iv。 */
    const val XUEXITONG_LOGIN_AES_KEY = "u2oh6Vu^HWe4_AES"

    /** PU 口袋官方 DesUtil 使用的 DES/ECB/PKCS5 密钥。 */
    val POCKET_DES_KEY = byteArrayOf(0x54, 0x46, 0x31, 0x32, 0x32, 0x20, 0x40, 0x23)
}
