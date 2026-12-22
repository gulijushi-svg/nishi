import NishiCore
import SwiftUI
import UIKit

/// Modal PDD QR scan login sheet (1:1 port of Android `PddQrLoginDialog.kt`).
/// Renders QR via `PickupBarcodeRenderer`, handles 54002 SMS verification and type=101 quiz challenges natively.
struct PddQrLoginSheet: View {
    let qrContent: String?
    let hint: String?
    let smsVerifySent: Bool
    let quiz: PddQrClient.QuizQuestion?
    let quizMessage: String?
    let busy: Bool
    let onVerifySms: @MainActor (String) -> Void
    let onAnswerQuiz: @MainActor ([String]) -> Void
    let onDismiss: @MainActor () -> Void

    @State private var smsCode = ""
    @State private var singleSelection: String?
    @State private var multiSelection: Set<String> = []
    @State private var shareImage: UIImage?
    @State private var showShareSheet = false
    @State private var saveFeedback: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    if let hint, !hint.isEmpty {
                        Text(hint)
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkSecondary)
                            .multilineTextAlignment(.center)
                    }

                    if let saveFeedback {
                        NishiBanner(text: saveFeedback, tint: NishiTheme.signalGreen)
                    }

                    if !smsVerifySent && quiz == nil {
                        qrSection
                    }

                    if smsVerifySent {
                        smsVerifySection
                    }

                    if let quiz {
                        quizSection(quiz)
                    }
                }
                .padding(20)
            }
            .background(NishiTheme.canvasBackground)
            .navigationTitle("拼多多 · 扫码登录")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭", action: onDismiss)
                }
            }
        }
        .sheet(isPresented: $showShareSheet) {
            if let shareImage {
                PickupActivityShareSheet(items: [shareImage])
            }
        }
        .onChange(of: quiz?.questionId) { _, _ in
            singleSelection = nil
            multiSelection = []
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.pdd.qr")
    }

    @ViewBuilder
    private var qrSection: some View {
        if let qrContent, !qrContent.isEmpty {
            VStack(spacing: 14) {
                if let cgImage = PickupBarcodeRenderer.generateCGImage(
                    content: qrContent,
                    format: .qr,
                    targetWidthPx: 560
                ) {
                    Image(decorative: cgImage, scale: 1)
                        .interpolation(.none)
                        .resizable()
                        .aspectRatio(1, contentMode: .fit)
                        .frame(width: 240, height: 240)
                        .padding(10)
                        .background(Color.white, in: RoundedRectangle(cornerRadius: 16, style: .continuous))

                    Text("仅限本人扫码，请勿转发给他人。使用后请删除登录码。")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .multilineTextAlignment(.center)

                    HStack(spacing: 10) {
                        Button {
                            shareImage = UIImage(cgImage: cgImage)
                            showShareSheet = true
                        } label: {
                            Label("分享二维码", systemImage: "square.and.arrow.up")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)

                        Button {
                            UIPasteboard.general.image = UIImage(cgImage: cgImage)
                            saveFeedback = "已复制二维码图片，使用后请清除剪贴板"
                            NishiHaptics.notify(.success)
                        } label: {
                            Label("复制图片", systemImage: "doc.on.doc")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                    }
                } else {
                    Text("无法生成二维码，请关闭后重试")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.signalRed)
                }
            }
            .padding(18)
            .frame(maxWidth: .infinity)
            .nishiCard(cornerRadius: 20)
        } else {
            VStack(spacing: 12) {
                ProgressView()
                    .controlSize(.large)
                Text("正在生成二维码…")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            .frame(maxWidth: .infinity, minHeight: 220)
            .nishiCard(cornerRadius: 20)
        }
    }

    private var smsVerifySection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("短信二次验证")
                .font(.headline)
            TextField("请输入 6 位短信验证码", text: Binding(
                get: { smsCode },
                set: { smsCode = String($0.filter(\.isNumber).prefix(6)) }
            ))
            .keyboardType(.numberPad)
            .textContentType(.oneTimeCode)
            .textFieldStyle(.roundedBorder)

            Button {
                onVerifySms(smsCode)
            } label: {
                Text(busy ? "验证中…" : "验证并登录")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .disabled(smsCode.isEmpty || busy)
        }
        .padding(16)
        .nishiCard(cornerRadius: 18)
    }

    private func quizSection(_ question: PddQrClient.QuizQuestion) -> some View {
        let multi = question.correctAnswerCnt > 1
        let sortedEntries = question.options.sorted { $0.key < $1.key }
        let selectedKeys: [String] = multi ? Array(multiSelection).sorted() : (singleSelection.map { [$0] } ?? [])
        let canSubmit = !selectedKeys.isEmpty && (!multi || selectedKeys.count == question.correctAnswerCnt) && !busy
        let allImages = !sortedEntries.isEmpty && sortedEntries.allSatisfy { $0.value.hasPrefix("http") }

        return VStack(alignment: .leading, spacing: 12) {
            Text(
                (question.desc.isEmpty ? "请选择正确答案" : question.desc)
                    + (multi ? "（需选 \(question.correctAnswerCnt) 项）" : "（单选）")
            )
            .font(.headline)

            if let quizMessage, !quizMessage.isEmpty {
                Text(quizMessage)
                    .font(.caption)
                    .foregroundStyle(NishiTheme.signalRed)
            }

            if allImages {
                LazyVGrid(
                    columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3),
                    spacing: 8
                ) {
                    ForEach(sortedEntries, id: \.key) { key, urlText in
                        let checked = multi ? multiSelection.contains(key) : singleSelection == key
                        Button {
                            toggleQuizOption(key: key, multi: multi, maxCount: question.correctAnswerCnt)
                        } label: {
                            ZStack(alignment: .topTrailing) {
                                AsyncImage(url: URL(string: urlText)) { phase in
                                    switch phase {
                                    case .success(let image):
                                        image.resizable().scaledToFill()
                                    default:
                                        Color(uiColor: .secondarySystemFill)
                                            .overlay(ProgressView())
                                    }
                                }
                                .frame(minHeight: 88)
                                .aspectRatio(1, contentMode: .fill)
                                .clipped()

                                if checked {
                                    Image(systemName: "checkmark.circle.fill")
                                        .font(.title3)
                                        .foregroundStyle(NishiTheme.accentBlue)
                                        .background(Color.white, in: Circle())
                                        .padding(6)
                                }
                            }
                            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                    .strokeBorder(
                                        checked ? NishiTheme.accentBlue : NishiTheme.hairline,
                                        lineWidth: checked ? 2 : 1
                                    )
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
            } else {
                VStack(spacing: 8) {
                    ForEach(sortedEntries, id: \.key) { key, value in
                        let checked = multi ? multiSelection.contains(key) : singleSelection == key
                        Button {
                            toggleQuizOption(key: key, multi: multi, maxCount: question.correctAnswerCnt)
                        } label: {
                            HStack(spacing: 10) {
                                Image(systemName: multi
                                    ? (checked ? "checkmark.square.fill" : "square")
                                    : (checked ? "largecircle.fill.circle" : "circle"))
                                    .foregroundStyle(checked ? NishiTheme.accentBlue : NishiTheme.inkTertiary)
                                if value.hasPrefix("http"), let imgURL = URL(string: value) {
                                    AsyncImage(url: imgURL) { phase in
                                        switch phase {
                                        case .success(let image):
                                            image.resizable().scaledToFit().frame(maxHeight: 88)
                                        default:
                                            ProgressView().frame(height: 60)
                                        }
                                    }
                                } else {
                                    Text(value)
                                        .font(.body)
                                        .foregroundStyle(NishiTheme.inkPrimary)
                                        .multilineTextAlignment(.leading)
                                }
                                Spacer()
                            }
                            .padding(10)
                            .background(
                                checked ? NishiTheme.accentBlue.opacity(0.08) : NishiTheme.secondarySurface,
                                in: RoundedRectangle(cornerRadius: 10, style: .continuous)
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            Button {
                onAnswerQuiz(selectedKeys)
            } label: {
                Text(busy ? "提交中…" : (multi ? "提交答案（\(selectedKeys.count)/\(question.correctAnswerCnt)）" : "提交答案"))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .disabled(!canSubmit)
        }
        .padding(16)
        .nishiCard(cornerRadius: 18)
    }

    private func toggleQuizOption(key: String, multi: Bool, maxCount: Int) {
        NishiHaptics.selection()
        if multi {
            if multiSelection.contains(key) {
                multiSelection.remove(key)
            } else if multiSelection.count < maxCount {
                multiSelection.insert(key)
            }
        } else {
            singleSelection = key
        }
    }
}

private struct PickupActivityShareSheet: UIViewControllerRepresentable {
    let items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}
