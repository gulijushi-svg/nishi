// CURSOR-OWNED: notice detail, read state, archive, and attachment preview.
import NishiCore
import SwiftUI
import WebKit

struct NoticeDetailView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.openURL) private var openURL
    let notice: XuexitongNotice
    @State private var showPreview = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        NishiStatusPill(text: notice.category.label, tint: NishiTheme.accentBlue)
                        if isUnread {
                            NishiStatusPill(text: "未读", tint: NishiTheme.signalRed)
                        }
                        if isArchived {
                            NishiStatusPill(text: "已归档", tint: NishiTheme.signalIndigo)
                        }
                    }
                    Text(notice.title)
                        .font(.title3.weight(.bold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .textSelection(.enabled)
                    HStack(spacing: 8) {
                        if !notice.sender.isEmpty {
                            Label(notice.sender, systemImage: "person")
                        }
                        if !notice.timeText.isEmpty {
                            Label(notice.timeText, systemImage: "clock")
                        }
                    }
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
                }
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .nishiCard()

                VStack(alignment: .leading, spacing: 8) {
                    Text("正文")
                        .font(.headline)
                    Text(notice.content.isEmpty ? "这条通知没有正文。" : notice.content)
                        .font(.body)
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(16)
                .nishiCard()

                attachmentCard

                HStack(spacing: 10) {
                    Button(isLocallyRead ? "标为未读" : "标为已读") {
                        NishiFeatureStore.markNoticeRead(env, id: notice.id, read: !isLocallyRead)
                    }
                    .buttonStyle(.bordered)
                    Button(isArchived ? "取消归档" : "归档") {
                        NishiFeatureStore.setNoticeArchived(env, id: notice.id, archived: !isArchived)
                    }
                    .buttonStyle(.bordered)
                }
            }
            .padding(16)
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("通知详情")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            if notice.serverUnread && !isLocallyRead {
                NishiFeatureStore.markNoticeRead(env, id: notice.id, read: true)
            }
        }
        .sheet(isPresented: $showPreview) {
            if let url = attachmentURL {
                AttachmentPreviewView(title: notice.attachmentName, url: url)
            }
        }
    }

    @ViewBuilder
    private var attachmentCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("附件")
                .font(.headline)
            if notice.attachmentName.isEmpty && notice.attachmentUrl.isEmpty {
                Text("没有附件")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
            } else {
                HStack(spacing: 12) {
                    NishiIconBadge(systemName: attachmentSymbol, tint: NishiTheme.signalIndigo)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(notice.attachmentName.isEmpty ? "未命名附件" : notice.attachmentName)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(NishiTheme.inkPrimary)
                        Text(attachmentMeta)
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    Spacer(minLength: 0)
                }
                if attachmentURL != nil {
                    Button("预览附件") { showPreview = true }
                        .buttonStyle(.borderedProminent)
                    Button("在浏览器中打开") {
                        if let url = attachmentURL {
                            openURL(url)
                        }
                    }
                    .buttonStyle(.bordered)
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .nishiCard()
    }

    private var isArchived: Bool {
        env.settings.xuexitongArchivedIds.contains(notice.id)
    }

    private var isLocallyRead: Bool {
        env.settings.xuexitongReadIds.contains(notice.id)
    }

    private var isUnread: Bool {
        notice.serverUnread && !isLocallyRead && !isArchived
    }

    private var attachmentURL: URL? {
        let raw = notice.attachmentUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty else { return nil }
        return URL(string: raw)
    }

    private var attachmentSymbol: String {
        switch notice.attachmentKind {
        case "work": return "pencil.and.list.clipboard"
        case "exam": return "doc.text.fill"
        default: return "paperclip"
        }
    }

    private var attachmentMeta: String {
        var parts: [String] = []
        switch notice.attachmentKind {
        case "work": parts.append("作业")
        case "exam": parts.append("考试")
        case let kind where !kind.isEmpty: parts.append(kind)
        default: break
        }
        if !notice.attachmentSize.isEmpty {
            parts.append(notice.attachmentSize)
        }
        if let deadline = notice.deadline, !deadline.isEmpty {
            parts.append("截止 \(deadline)")
        }
        return parts.isEmpty ? "可在应用内预览" : parts.joined(separator: " · ")
    }
}

private struct AttachmentPreviewView: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    let url: URL

    var body: some View {
        NavigationStack {
            Group {
                if isImage {
                    AsyncImage(url: url) { phase in
                        switch phase {
                        case .success(let image):
                            image.resizable().scaledToFit()
                        case .failure:
                            NoticeWebPreview(url: url)
                        default:
                            ProgressView("正在加载附件")
                        }
                    }
                } else {
                    NoticeWebPreview(url: url)
                }
            }
            .background(NishiTheme.canvasBackground)
            .navigationTitle(title.isEmpty ? "附件预览" : title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                }
            }
        }
    }

    private var isImage: Bool {
        let path = url.path.lowercased()
        return ["png", "jpg", "jpeg", "gif", "webp"].contains { path.hasSuffix(".\($0)") }
    }
}

private struct NoticeWebPreview: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> WKWebView {
        let webView = WKWebView()
        webView.load(URLRequest(url: url))
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
