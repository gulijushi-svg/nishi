// Camera scan for the drinking-water and laundry device codes.
import AVFoundation
import SwiftUI

struct DeviceQrScanSheet: View {
    @Environment(\.dismiss) private var dismiss
    var onCode: (String) -> Void
    var onFailure: (String) -> Void

    var body: some View {
        NavigationStack {
            DeviceQrScanner(
                onCode: { code in
                    dismiss()
                    onCode(code)
                },
                onFailure: { text in
                    dismiss()
                    onFailure(text)
                }
            )
            .ignoresSafeArea()
            .navigationTitle("扫描二维码")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }
                }
            }
        }
    }
}

private struct DeviceQrScanner: UIViewControllerRepresentable {
    var onCode: (String) -> Void
    var onFailure: (String) -> Void

    func makeUIViewController(context: Context) -> DeviceQrScannerController {
        let controller = DeviceQrScannerController()
        controller.onCode = onCode
        controller.onFailure = onFailure
        return controller
    }

    func updateUIViewController(_ controller: DeviceQrScannerController, context: Context) {
        controller.onCode = onCode
        controller.onFailure = onFailure
    }
}

final class DeviceQrScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onCode: (String) -> Void = { _ in }
    var onFailure: (String) -> Void = { _ in }

    private let session = AVCaptureSession()
    private let preview = AVCaptureVideoPreviewLayer()
    private var didEmit = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        preview.videoGravity = .resizeAspectFill
        view.layer.addSublayer(preview)
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            configure()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    if granted {
                        self?.configure()
                    } else {
                        self?.fail("需要相机权限才能扫码，也可手动输入设备编号")
                    }
                }
            }
        default:
            fail("需要相机权限才能扫码，也可手动输入设备编号")
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview.frame = view.bounds
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        if session.isRunning {
            session.stopRunning()
        }
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        guard !didEmit else { return }
        let code = metadataObjects
            .compactMap { $0 as? AVMetadataMachineReadableCodeObject }
            .compactMap(\.stringValue)
            .first?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard let code, !code.isEmpty else { return }
        didEmit = true
        session.stopRunning()
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        onCode(code)
    }

    private func configure() {
        guard let device = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input) else {
            fail("这台设备无法打开相机，请手动输入设备编号")
            return
        }
        session.beginConfiguration()
        session.addInput(input)
        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else {
            session.commitConfiguration()
            fail("这台设备无法打开相机，请手动输入设备编号")
            return
        }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: .main)
        if output.availableMetadataObjectTypes.contains(.qr) {
            output.metadataObjectTypes = [.qr]
        }
        session.commitConfiguration()
        preview.session = session
        DispatchQueue.global(qos: .userInitiated).async { [session] in
            session.startRunning()
        }
    }

    private func fail(_ text: String) {
        guard !didEmit else { return }
        didEmit = true
        onFailure(text)
    }
}
