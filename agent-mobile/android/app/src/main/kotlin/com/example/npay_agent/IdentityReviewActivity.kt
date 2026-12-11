package com.example.npay_agent

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.SurfaceTexture
import android.hardware.camera2.*
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.*
import android.widget.*

/** Assisted visual check. The camera frame stays in RAM; only confirmation returns to Flutter. */
class IdentityReviewActivity : Activity(), TextureView.SurfaceTextureListener {
    private lateinit var preview: TextureView
    private lateinit var still: ImageView
    private lateinit var hint: TextView
    private lateinit var action: Button
    private lateinit var secondary: Button
    private var frame: Bitmap? = null
    private var camera: CameraDevice? = null
    private var session: CameraCaptureSession? = null
    private var surface: Surface? = null
    private var generation = 0
    private var opening = false
    private var active = false
    private val ui = Handler(Looper.getMainLooper())
    private fun t(en: String, ar: String) = if (intent.getBooleanExtra("arabic", false)) ar else en
    private fun side() = if (intent.getStringExtra("side") == "front") t("front","الوجه الأمامي") else t("back","الوجه الخلفي")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.rgb(23,61,49)); setPadding(28,32,28,24) }
        root.layoutDirection = if (intent.getBooleanExtra("arabic",false)) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
        hint = TextView(this).apply { setTextColor(Color.WHITE); textSize = 18f }
        preview = TextureView(this).apply { surfaceTextureListener = this@IdentityReviewActivity }
        still = ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_CENTER; visibility = View.GONE }
        val view = FrameLayout(this).apply { addView(preview); addView(still) }
        action = Button(this)
        secondary = Button(this)
        val cancel = Button(this).apply { text=t("Cancel","إلغاء"); setOnClickListener { finish() } }
        root.addView(hint); root.addView(view, LinearLayout.LayoutParams(-1,0,1f))
        root.addView(action); root.addView(secondary); root.addView(cancel)
        setContentView(root)
        secondary.visibility = View.GONE
        ready()
    }
    private fun ready() {
        hint.text = t("Frame the ","صوّر ") + side() + t(" of the printed test card. Check the edges, focus and glare."," للمستند التجريبي. تحقق من وضوح الحواف والإضاءة.")
        action.text = t("Capture for review","التقاط للمراجعة")
        action.isEnabled = false
        action.setOnClickListener {
            val w = minOf(960,preview.width)
            if (w <= 0 || preview.height <= 0) return@setOnClickListener
            val bitmap = preview.getBitmap(w,(w.toLong()*preview.height/preview.width).toInt().coerceIn(1,1600)) ?: return@setOnClickListener
            releaseCamera()
            frame=bitmap; still.setImageBitmap(bitmap); still.visibility=View.VISIBLE
            hint.text=t("Check the selected side against the test document. This image stays on the device.","قارن الوجه المحدد بالمستند التجريبي. تبقى هذه الصورة على الجهاز.")
            action.text=t("Confirm visual review","تأكيد المراجعة"); action.isEnabled=true
            action.setOnClickListener { setResult(RESULT_OK); finish() }
            secondary.visibility=View.VISIBLE; secondary.text=t("Retake","إعادة الالتقاط")
            secondary.setOnClickListener { discard(); ready(); openIfReady() }
        }
    }
    private fun discard() {
        still.setImageDrawable(null); still.visibility=View.GONE; frame?.recycle(); frame=null; secondary.visibility=View.GONE
    }
    override fun onResume() { super.onResume(); active=true; ready(); openIfReady() }
    override fun onPause() { active=false; releaseCamera(); discard(); super.onPause() }
    private fun releaseCamera() {
        generation++; opening=false; session?.close();session=null;camera?.close();camera=null;surface?.release();surface=null
        action.isEnabled=false
    }
    private fun unavailable() {
        releaseCamera(); hint.text=t("Camera unavailable. Retry or return to the test document.","الكاميرا غير متاحة. أعد المحاولة أو ارجع للمستند التجريبي.")
        action.text=t("Retry","إعادة المحاولة");action.isEnabled=true;action.setOnClickListener { ready();openIfReady() }
    }
    private fun openIfReady() {
        val texture=preview.surfaceTexture ?: return
        if (!active || opening || frame!=null || camera!=null) return
        if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){
            hint.text=t("Camera access is needed to view the test card. Images are never saved to your gallery.","يلزم إذن الكاميرا لمراجعة المستند التجريبي. لن تحفظ الصور في المعرض.")
            action.text=t("Allow camera","السماح بالكاميرا");action.isEnabled=true
            action.setOnClickListener { requestPermissions(arrayOf(Manifest.permission.CAMERA),45) }
            return
        }
        try {
            val manager=getSystemService(CAMERA_SERVICE) as CameraManager
            val id=manager.cameraIdList.firstOrNull { manager.getCameraCharacteristics(it)[CameraCharacteristics.LENS_FACING]==CameraCharacteristics.LENS_FACING_BACK } ?: return unavailable()
            val sizes=manager.getCameraCharacteristics(id)[CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP]?.getOutputSizes(SurfaceTexture::class.java)
            val size=sizes?.filter{it.width<=1920&&it.height<=1080}?.maxByOrNull{it.width*it.height} ?: sizes?.minByOrNull{it.width*it.height} ?: return unavailable()
            texture.setDefaultBufferSize(size.width,size.height)
            opening=true; val current=++generation
            manager.openCamera(id,object:CameraDevice.StateCallback(){
                override fun onOpened(device:CameraDevice){
                    if(!active||generation!=current){device.close();return}
                    camera=device;opening=false
                    val output=Surface(texture);surface=output
                    try {
                        device.createCaptureSession(listOf(output),object:CameraCaptureSession.StateCallback(){
                            override fun onConfigured(s:CameraCaptureSession){
                                if(!active||generation!=current){s.close();return}
                                session=s
                                try {
                                    val request=device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply { addTarget(output) }
                                    s.setRepeatingRequest(request.build(),null,ui);ready();action.isEnabled=true
                                }catch(e:CameraAccessException){unavailable()}
                            }
                            override fun onConfigureFailed(s:CameraCaptureSession){s.close();if(generation==current)unavailable()}
                        },ui)
                    }catch(e:CameraAccessException){unavailable()}
                }
                override fun onDisconnected(d:CameraDevice){d.close();if(generation==current)unavailable()}
                override fun onError(d:CameraDevice,error:Int){d.close();if(generation==current)unavailable()}
            },ui)
        }catch(e:CameraAccessException){unavailable()}catch(e:SecurityException){unavailable()}
    }
    override fun onRequestPermissionsResult(code:Int,permissions:Array<out String>,grants:IntArray){
        super.onRequestPermissionsResult(code,permissions,grants)
        if(code!=45)return
        if(grants.firstOrNull()==PackageManager.PERMISSION_GRANTED){ready();openIfReady();return}
        hint.text=t("Camera permission was denied. You can review the test kit or change your app permissions.","رُفض إذن الكاميرا. يمكنك مراجعة المستند التجريبي أو تعديل الأذونات.")
        action.isEnabled=true;action.text=t("App settings","إعدادات التطبيق")
        action.setOnClickListener { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+packageName))) }
    }
    override fun onSurfaceTextureAvailable(s:SurfaceTexture,w:Int,h:Int){openIfReady()}
    override fun onSurfaceTextureSizeChanged(s:SurfaceTexture,w:Int,h:Int){}
    override fun onSurfaceTextureUpdated(s:SurfaceTexture){}
    override fun onSurfaceTextureDestroyed(s:SurfaceTexture):Boolean{releaseCamera();return true}
}
