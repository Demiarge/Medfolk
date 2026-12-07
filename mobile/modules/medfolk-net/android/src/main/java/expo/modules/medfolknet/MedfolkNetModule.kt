package expo.modules.medfolknet

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.DataFormatException
import java.util.zip.Deflater
import java.util.zip.Inflater
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.spec.ECGenParameterSpec
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

// Line-framed TCP (one JSON message per line), NSD advertise/discover, HMAC, zip and the
// relay's sealed packets. Kept small on purpose: all protocol logic lives in TypeScript.
//
// Relay packet: [1][12-byte nonce][AES-256-GCM ciphertext + 16-byte tag], AAD = [1].
// Plaintext: [u32 big-endian n][n bytes raw-deflated header JSON][file bytes, as is].
class MedfolkNetModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("No React context")

  private val io = Executors.newCachedThreadPool()
  private val nextId = AtomicInteger(1)
  private val connections = ConcurrentHashMap<Int, Connection>()
  private var server: ServerSocket? = null

  private var nsd: NsdManager? = null
  private var registration: NsdManager.RegistrationListener? = null
  private var discovery: NsdManager.DiscoveryListener? = null
  private var multicastLock: WifiManager.MulticastLock? = null
  private val resolveQueue = ConcurrentLinkedQueue<NsdServiceInfo>()
  @Volatile private var resolving = false
  private val keyPairs = ConcurrentHashMap<Int, PrivateKey>()
  private val random = SecureRandom()

  private inner class Connection(val id: Int, val socket: Socket) {
    private val writer = BufferedWriter(OutputStreamWriter(socket.getOutputStream(), Charsets.UTF_8))

    fun start() {
      io.execute {
        try {
          val reader = BufferedReader(InputStreamReader(socket.getInputStream(), Charsets.UTF_8))
          while (true) {
            val line = reader.readLine() ?: break
            sendEvent("onLine", mapOf("id" to id, "line" to line))
          }
        } catch (_: Exception) {
        } finally {
          close()
        }
      }
    }

    fun send(line: String) {
      io.execute {
        try {
          synchronized(writer) {
            writer.write(line)
            writer.write("\n")
            writer.flush()
          }
        } catch (_: Exception) {
          close()
        }
      }
    }

    fun close() {
      if (connections.remove(id) != null) {
        try { socket.close() } catch (_: Exception) {}
        sendEvent("onClose", mapOf("id" to id))
      }
    }
  }

  private fun adopt(socket: Socket): Connection {
    socket.tcpNoDelay = true
    val conn = Connection(nextId.getAndIncrement(), socket)
    connections[conn.id] = conn
    return conn
  }

  // file:// URIs from expo-file-system are percent-encoded; plain paths pass through.
  private fun path(uriOrPath: String): String =
    if (uriOrPath.startsWith("file:")) android.net.Uri.parse(uriOrPath).path ?: uriOrPath else uriOrPath

  override fun definition() = ModuleDefinition {
    Name("MedfolkNet")

    Events("onServiceFound", "onServiceLost", "onConnection", "onLine", "onClose")

    AsyncFunction("startServer") { promise: Promise ->
      io.execute {
        try {
          server?.close()
          val s = ServerSocket()
          s.reuseAddress = true
          s.bind(InetSocketAddress(0))
          server = s
          promise.resolve(s.localPort)
          while (!s.isClosed) {
            val socket = try { s.accept() } catch (_: Exception) { break }
            val conn = adopt(socket)
            sendEvent(
              "onConnection",
              mapOf("id" to conn.id, "host" to (socket.inetAddress?.hostAddress ?: ""))
            )
            conn.start()
          }
        } catch (e: Exception) {
          promise.reject("ERR_SERVER", e.message ?: "Could not start server", e)
        }
      }
    }

    Function("stopServer") {
      try { server?.close() } catch (_: Exception) {}
      server = null
    }

    AsyncFunction("connect") { host: String, port: Int, timeoutMs: Int, promise: Promise ->
      io.execute {
        try {
          val socket = Socket()
          socket.connect(InetSocketAddress(host, port), timeoutMs)
          val conn = adopt(socket)
          conn.start()
          promise.resolve(conn.id)
        } catch (e: Exception) {
          promise.reject("ERR_CONNECT", e.message ?: "Could not connect", e)
        }
      }
    }

    Function("send") { id: Int, line: String ->
      val conn = connections[id] ?: return@Function false
      conn.send(line)
      true
    }

    Function("close") { id: Int ->
      connections[id]?.close()
    }

    Function("localIpAddress") {
      NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
        .filter { it.isUp && !it.isLoopback }
        .sortedByDescending { it.name.startsWith("wlan") }
        .flatMap { it.inetAddresses.toList() }
        .firstOrNull { it is Inet4Address && !it.isLoopbackAddress }
        ?.hostAddress
    }

    AsyncFunction("advertise") { name: String, type: String, port: Int, txt: Map<String, String>, promise: Promise ->
      val manager = nsd ?: (context.getSystemService(Context.NSD_SERVICE) as NsdManager).also { nsd = it }
      registration?.let { try { manager.unregisterService(it) } catch (_: Exception) {} }
      val info = NsdServiceInfo().apply {
        serviceName = name
        serviceType = type
        setPort(port)
        txt.forEach { (k, v) -> setAttribute(k, v) }
      }
      val listener = object : NsdManager.RegistrationListener {
        override fun onServiceRegistered(info: NsdServiceInfo) { promise.resolve(info.serviceName) }
        override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) {
          promise.reject("ERR_ADVERTISE", "Registration failed ($code)", null)
        }
        override fun onServiceUnregistered(info: NsdServiceInfo) {}
        override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) {}
      }
      registration = listener
      manager.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
    }

    Function("stopAdvertising") {
      registration?.let { try { nsd?.unregisterService(it) } catch (_: Exception) {} }
      registration = null
    }

    Function("startDiscovery") { type: String ->
      val manager = nsd ?: (context.getSystemService(Context.NSD_SERVICE) as NsdManager).also { nsd = it }
      if (discovery != null) return@Function
      val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      multicastLock = wifi.createMulticastLock("medfolk-nsd").apply {
        setReferenceCounted(false)
        acquire()
      }
      val listener = object : NsdManager.DiscoveryListener {
        override fun onDiscoveryStarted(serviceType: String) {}
        override fun onDiscoveryStopped(serviceType: String) {}
        override fun onStartDiscoveryFailed(serviceType: String, code: Int) { discovery = null }
        override fun onStopDiscoveryFailed(serviceType: String, code: Int) {}
        override fun onServiceFound(info: NsdServiceInfo) {
          resolveQueue.add(info)
          resolveNext()
        }
        override fun onServiceLost(info: NsdServiceInfo) {
          sendEvent("onServiceLost", mapOf("name" to info.serviceName))
        }
      }
      discovery = listener
      manager.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, listener)
    }

    Function("stopDiscovery") {
      discovery?.let { try { nsd?.stopServiceDiscovery(it) } catch (_: Exception) {} }
      discovery = null
      resolveQueue.clear()
      multicastLock?.let { if (it.isHeld) it.release() }
      multicastLock = null
    }

    Function("hmacSha256") { keyHex: String, message: String ->
      val mac = Mac.getInstance("HmacSHA256")
      mac.init(SecretKeySpec(hexToBytes(keyHex), "HmacSHA256"))
      bytesToHex(mac.doFinal(message.toByteArray(Charsets.UTF_8)))
    }

    // P-256 key pair for pairing; the private key never leaves native memory.
    Function("ecdhKeyPair") {
      val gen = KeyPairGenerator.getInstance("EC")
      gen.initialize(ECGenParameterSpec("secp256r1"))
      val pair = gen.generateKeyPair()
      val id = nextId.getAndIncrement()
      keyPairs[id] = pair.private
      mapOf("id" to id, "publicKey" to Base64.getEncoder().encodeToString(pair.public.encoded))
    }

    // SHA-256 of the shared secret, hex. Consumes the private key.
    Function("ecdhShared") { id: Int, peerPublicKey: String ->
      val private = keyPairs.remove(id) ?: throw IllegalStateException("Unknown key pair")
      val peer = KeyFactory.getInstance("EC")
        .generatePublic(X509EncodedKeySpec(Base64.getDecoder().decode(peerPublicKey)))
      val agreement = KeyAgreement.getInstance("ECDH")
      agreement.init(private)
      agreement.doPhase(peer, true)
      bytesToHex(MessageDigest.getInstance("SHA-256").digest(agreement.generateSecret()))
    }

    Function("forgetKeyPair") { id: Int -> keyPairs.remove(id) }

    // For the app lock PIN. Runs off the JS thread; ~100k iterations take a few hundred ms.
    AsyncFunction("pbkdf2") { password: String, saltHex: String, iterations: Int ->
      val spec = PBEKeySpec(password.toCharArray(), hexToBytes(saltHex), iterations, 256)
      try {
        bytesToHex(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded)
      } finally {
        spec.clearPassword()
      }
    }

    Function("updateWidget") { json: String ->
      MedfolkWidgetProvider.save(context, json)
    }

    Function("widgetCount") {
      val manager = android.appwidget.AppWidgetManager.getInstance(context)
      manager.getAppWidgetIds(
        android.content.ComponentName(context, MedfolkWidgetProvider::class.java)
      ).size
    }

    AsyncFunction("zipDirectory") { sourceDir: String, destFile: String ->
      val root = File(path(sourceDir))
      ZipOutputStream(FileOutputStream(File(path(destFile)))).use { zip ->
        root.walkTopDown().filter { it.isFile }.forEach { file ->
          zip.putNextEntry(ZipEntry(file.relativeTo(root).invariantSeparatorsPath))
          FileInputStream(file).use { it.copyTo(zip) }
          zip.closeEntry()
        }
      }
    }

    AsyncFunction("unzip") { sourceFile: String, destDir: String ->
      val root = File(path(destDir)).canonicalFile
      root.mkdirs()
      ZipInputStream(FileInputStream(File(path(sourceFile)))).use { zip ->
        while (true) {
          val entry = zip.nextEntry ?: break
          val target = File(root, entry.name).canonicalFile
          // zip-slip guard
          if (!target.path.startsWith(root.path + File.separator)) continue
          if (entry.isDirectory) {
            target.mkdirs()
          } else {
            target.parentFile?.mkdirs()
            FileOutputStream(target).use { zip.copyTo(it) }
          }
        }
      }
    }

    // One JPEG per page, `width` pixels wide. Throws for files PdfRenderer can't open
    // (password-protected or broken), so the caller can fall back to another app.
    AsyncFunction("renderPdf") { sourceFile: String, destDir: String, width: Int ->
      val dir = File(path(destDir))
      dir.mkdirs()
      val pages = mutableListOf<Map<String, Any>>()
      val fd = ParcelFileDescriptor.open(File(path(sourceFile)), ParcelFileDescriptor.MODE_READ_ONLY)
      val renderer = PdfRenderer(fd)
      try {
        for (i in 0 until renderer.pageCount) {
          val page = renderer.openPage(i)
          try {
            val height = (width.toDouble() * page.height / page.width).toInt()
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            bitmap.eraseColor(Color.WHITE)
            page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            val out = File(dir, "page-${i + 1}.jpg")
            FileOutputStream(out).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
            bitmap.recycle()
            pages.add(mapOf("uri" to android.net.Uri.fromFile(out).toString(), "width" to width, "height" to height))
          } finally {
            page.close()
          }
        }
      } finally {
        renderer.close()
        fd.close()
      }
      pages
    }

    // Seals header + an optional file slice and POSTs it; resolves with the HTTP answer.
    AsyncFunction("relayUpload") { url: String, mailbox: String, keyHex: String, header: String,
                                   filePath: String?, offset: Double, length: Int, promise: Promise ->
      io.execute {
        try {
          val body = if (filePath != null && length > 0) readSlice(path(filePath), offset.toLong(), length) else ByteArray(0)
          val packet = seal(hexToBytes(keyHex), header.toByteArray(Charsets.UTF_8), body)
          val conn = relayConnection(url, "POST", mailbox)
          try {
            conn.doOutput = true
            conn.setRequestProperty("content-type", "application/octet-stream")
            conn.setFixedLengthStreamingMode(packet.size)
            conn.outputStream.use { it.write(packet) }
            val status = conn.responseCode
            promise.resolve(mapOf("status" to status, "body" to responseText(conn, status)))
          } finally {
            conn.disconnect()
          }
        } catch (e: Exception) {
          promise.reject("ERR_RELAY", e.message ?: "Network error", e)
        }
      }
    }

    // GETs a packet and opens it. The file part (if any) goes to bodyPath. header is null when
    // the packet can't be opened (wrong key, damaged or forged).
    AsyncFunction("relayDownload") { url: String, mailbox: String, keyHex: String, bodyPath: String, promise: Promise ->
      io.execute {
        try {
          val conn = relayConnection(url, "GET", mailbox)
          val data: ByteArray
          try {
            val status = conn.responseCode
            if (status != 200) {
              responseText(conn, status)
              promise.resolve(mapOf("status" to status, "header" to null, "bodyBytes" to 0))
              return@execute
            }
            data = readLimited(conn.inputStream, MAX_PACKET_DOWNLOAD)
          } finally {
            conn.disconnect()
          }
          val opened = try { unseal(hexToBytes(keyHex), data) } catch (_: Exception) { null }
          if (opened == null) {
            promise.resolve(mapOf("status" to 200, "header" to null, "bodyBytes" to 0))
            return@execute
          }
          val bodyBytes = opened.plain.size - opened.bodyStart
          if (bodyBytes > 0) {
            val target = File(path(bodyPath))
            target.parentFile?.mkdirs()
            FileOutputStream(target).use { it.write(opened.plain, opened.bodyStart, bodyBytes) }
          }
          promise.resolve(mapOf("status" to 200, "header" to opened.header, "bodyBytes" to bodyBytes))
        } catch (e: Exception) {
          promise.reject("ERR_RELAY", e.message ?: "Network error", e)
        }
      }
    }

    AsyncFunction("joinFiles") { sources: List<String>, destFile: String ->
      val target = File(path(destFile))
      target.parentFile?.mkdirs()
      FileOutputStream(target).use { out ->
        sources.forEach { source -> FileInputStream(File(path(source))).use { it.copyTo(out) } }
      }
    }

    OnDestroy {
      try { server?.close() } catch (_: Exception) {}
      connections.values.toList().forEach { it.close() }
      registration?.let { try { nsd?.unregisterService(it) } catch (_: Exception) {} }
      discovery?.let { try { nsd?.stopServiceDiscovery(it) } catch (_: Exception) {} }
      multicastLock?.let { if (it.isHeld) it.release() }
      io.shutdownNow()
    }
  }

  // NsdManager allows one resolve at a time; queue the rest.
  @Suppress("DEPRECATION")
  private fun resolveNext() {
    if (resolving) return
    val next = resolveQueue.poll() ?: return
    val manager = nsd ?: return
    resolving = true
    manager.resolveService(next, object : NsdManager.ResolveListener {
      override fun onResolveFailed(info: NsdServiceInfo, code: Int) {
        resolving = false
        resolveNext()
      }
      override fun onServiceResolved(info: NsdServiceInfo) {
        resolving = false
        val txt = info.attributes.mapValues { (_, v) -> v?.toString(Charsets.UTF_8) ?: "" }
        sendEvent(
          "onServiceFound",
          mapOf(
            "name" to info.serviceName,
            "host" to (info.host?.hostAddress ?: ""),
            "port" to info.port,
            "txt" to txt,
          )
        )
        resolveNext()
      }
    })
  }

  private class Opened(val header: String, val bodyStart: Int, val plain: ByteArray)

  private fun seal(key: ByteArray, header: ByteArray, body: ByteArray): ByteArray {
    val packed = deflate(header)
    val plain = ByteArray(4 + packed.size + body.size)
    plain[0] = (packed.size ushr 24).toByte()
    plain[1] = (packed.size ushr 16).toByte()
    plain[2] = (packed.size ushr 8).toByte()
    plain[3] = packed.size.toByte()
    System.arraycopy(packed, 0, plain, 4, packed.size)
    System.arraycopy(body, 0, plain, 4 + packed.size, body.size)
    val nonce = ByteArray(NONCE_BYTES).also { random.nextBytes(it) }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BITS, nonce))
    cipher.updateAAD(byteArrayOf(PACKET_VERSION))
    val sealed = cipher.doFinal(plain)
    val packet = ByteArray(1 + NONCE_BYTES + sealed.size)
    packet[0] = PACKET_VERSION
    System.arraycopy(nonce, 0, packet, 1, NONCE_BYTES)
    System.arraycopy(sealed, 0, packet, 1 + NONCE_BYTES, sealed.size)
    return packet
  }

  private fun unseal(key: ByteArray, packet: ByteArray): Opened? {
    if (packet.size < 1 + NONCE_BYTES + TAG_BITS / 8 + 4 || packet[0] != PACKET_VERSION) return null
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(
      Cipher.DECRYPT_MODE,
      SecretKeySpec(key, "AES"),
      GCMParameterSpec(TAG_BITS, packet, 1, NONCE_BYTES)
    )
    cipher.updateAAD(byteArrayOf(PACKET_VERSION))
    val plain = cipher.doFinal(packet, 1 + NONCE_BYTES, packet.size - 1 - NONCE_BYTES)
    val n = ((plain[0].toInt() and 0xff) shl 24) or ((plain[1].toInt() and 0xff) shl 16) or
      ((plain[2].toInt() and 0xff) shl 8) or (plain[3].toInt() and 0xff)
    if (n < 0 || 4 + n > plain.size) return null
    val header = inflate(plain.copyOfRange(4, 4 + n), MAX_HEADER_BYTES).toString(Charsets.UTF_8)
    return Opened(header, 4 + n, plain)
  }

  private fun deflate(data: ByteArray): ByteArray {
    val deflater = Deflater(Deflater.DEFAULT_COMPRESSION, true)
    try {
      deflater.setInput(data)
      deflater.finish()
      val out = ByteArrayOutputStream(maxOf(64, data.size / 4))
      val buf = ByteArray(64 * 1024)
      while (!deflater.finished()) out.write(buf, 0, deflater.deflate(buf))
      return out.toByteArray()
    } finally {
      deflater.end()
    }
  }

  // Limited so a bad packet can't blow up into gigabytes.
  private fun inflate(data: ByteArray, limit: Int): ByteArray {
    val inflater = Inflater(true)
    try {
      // Raw inflate may want one byte past the stream's end.
      inflater.setInput(data.copyOf(data.size + 1))
      val out = ByteArrayOutputStream(maxOf(64, data.size * 4))
      val buf = ByteArray(64 * 1024)
      while (!inflater.finished()) {
        val n = inflater.inflate(buf)
        if (n == 0 && (inflater.needsInput() || inflater.needsDictionary())) {
          throw DataFormatException("Truncated header")
        }
        out.write(buf, 0, n)
        if (out.size() > limit) throw DataFormatException("Header too big")
      }
      return out.toByteArray()
    } finally {
      inflater.end()
    }
  }

  private fun relayConnection(url: String, method: String, mailbox: String): HttpURLConnection {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.requestMethod = method
    conn.connectTimeout = 15_000
    conn.readTimeout = 60_000
    conn.useCaches = false
    conn.setRequestProperty("medfolk-mailbox", mailbox)
    return conn
  }

  private fun responseText(conn: HttpURLConnection, status: Int): String {
    val stream = (if (status >= 400) conn.errorStream else conn.inputStream) ?: return ""
    return String(readLimited(stream, 64 * 1024), Charsets.UTF_8)
  }

  private fun readLimited(stream: InputStream, limit: Int): ByteArray = stream.use { input ->
    val out = ByteArrayOutputStream()
    val buf = ByteArray(64 * 1024)
    while (true) {
      val n = input.read(buf)
      if (n < 0) break
      out.write(buf, 0, n)
      if (out.size() > limit) throw IllegalStateException("Response too big")
    }
    out.toByteArray()
  }

  private fun readSlice(file: String, offset: Long, length: Int): ByteArray =
    RandomAccessFile(file, "r").use { raf ->
      val size = raf.length()
      val n = minOf(length.toLong(), maxOf(0L, size - offset)).toInt()
      val out = ByteArray(n)
      raf.seek(offset)
      raf.readFully(out)
      out
    }

  private companion object {
    const val PACKET_VERSION: Byte = 1
    const val NONCE_BYTES = 12
    const val TAG_BITS = 128
    const val MAX_PACKET_DOWNLOAD = 9 * 1024 * 1024
    const val MAX_HEADER_BYTES = 32 * 1024 * 1024
  }

  private fun hexToBytes(hex: String): ByteArray =
    ByteArray(hex.length / 2) { i -> hex.substring(i * 2, i * 2 + 2).toInt(16).toByte() }

  private fun bytesToHex(bytes: ByteArray): String =
    bytes.joinToString("") { "%02x".format(it) }
}
