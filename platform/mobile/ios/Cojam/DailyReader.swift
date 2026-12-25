import SwiftUI

struct DailyReader: View {
    @ObservedObject var store: ReaderStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @State private var savedOnly = false
    @State private var current = 0

    private var language: String { Bundle.main.preferredLocalizations.first ?? "en" }

    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 12) {
                Image("LaunchMark").accessibilityHidden(true)
                Text("daily").font(.title2.bold())
                Spacer()
                if store.loading {
                    ProgressView().frame(width: 44, height: 44)
                } else {
                    Button { Task { await store.refresh() } } label: {
                        Image(systemName: "arrow.clockwise").frame(width: 44, height: 44)
                    }.accessibilityLabel("retry")
                }
                Button { dismiss() } label: {
                    Image(systemName: "xmark").fontWeight(.bold).frame(width: 44, height: 44)
                }.accessibilityLabel("close")
            }
            .padding(.top, 16).padding(.horizontal)
            Picker("daily", selection: $savedOnly) {
                Text("daily.questions").tag(false)
                Text("saved").tag(true)
            }
            .pickerStyle(.segmented)
            .padding(.horizontal)
            if savedOnly {
                saved
            } else if let round = store.list.daily {
                reader(round)
            } else if store.loading {
                Spacer()
                ProgressView("daily.loading")
                Spacer()
            } else {
                emptyState("wifi.exclamationmark", "daily.failed")
            }
            Button { dismiss() } label: {
                Text("return").font(.headline).padding().frame(maxWidth: .infinity)
                    .foregroundStyle(Color.ink).background(Color.lime, in: Capsule())
                    .overlay(Capsule().stroke(Color.ink, lineWidth: 2))
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .padding(.horizontal).padding(.bottom, 12)
        }
        .frame(maxWidth: 660)
        .frame(maxWidth: .infinity)
        .foregroundStyle(Color.ink).background(Color.paper)
        .presentationDragIndicator(.visible)
        .task { await store.refresh() }
        .onChange(of: phase) { state in
            if state == .active { Task { await store.refresh() } }
        }
        .alert("saved", isPresented: Binding(
            get: { store.notice != nil },
            set: { if !$0 { store.notice = nil } }
        )) {
            Button("ok") { store.notice = nil }
        } message: { if let notice = store.notice { Text(notice) } }
    }

    private func reader(_ round: DailyRound) -> some View {
        VStack(spacing: 10) {
            TimelineView(.periodic(from: .now, by: 30)) { timeline in
                HStack {
                    if store.cached {
                        Text("daily.cached").font(.caption.bold())
                        Text(round.fetchedAt, format: .dateTime.month().day().hour().minute())
                    } else if round.active(at: timeline.date) {
                        Text("daily.closes").font(.caption.bold())
                        Text(round.closesAt, format: .dateTime.month().day().hour().minute())
                    } else {
                        Text("daily.closed").font(.caption.bold())
                        Text(round.closesAt, format: .dateTime.month().day().hour().minute())
                    }
                    Spacer()
                    Text("\(current + 1) / \(round.questions.count)").bold().monospacedDigit()
                }
                .font(.subheadline)
                .foregroundStyle(Color.cojam)
                .padding(.horizontal, 20)
            }

            TabView(selection: $current) {
                ForEach(Array(round.questions.enumerated()), id: \.element.id) { index, question in
                    ScrollView {
                        card(question).padding(.horizontal, 18).padding(.vertical, 4)
                    }.tag(index)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .onChange(of: round.openedAt) { _ in current = 0 }
            HStack(spacing: 0) {
                ForEach(round.questions.indices, id: \.self) { index in
                    Button { current = index } label: {
                        Text("\(index + 1)").font(.subheadline.bold())
                            .foregroundStyle(index == current ? .white : Color.ink)
                            .frame(width: 32, height: 32)
                            .background(index == current ? Color.cojam : .white, in: Circle())
                            .frame(width: 44, height: 44)
                    }
                    .accessibilityAddTraits(index == current ? .isSelected : [])
                }
            }
        }
    }

    @ViewBuilder private var saved: some View {
        if store.list.saved.isEmpty {
            emptyState("bookmark", "saved.empty")
        } else {
            ScrollView {
                LazyVStack(spacing: 18) {
                    ForEach(store.list.saved) { question in card(question) }
                }.padding(.horizontal, 18).padding(.vertical, 4)
            }
        }
    }

    private func emptyState(_ icon: String, _ message: LocalizedStringKey) -> some View {
        VStack(spacing: 14) {
            Image(systemName: icon).font(.largeTitle).foregroundStyle(Color.cojam)
            Text(message).multilineTextAlignment(.center)
        }.padding(24).frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func card(_ question: DailyQuestion) -> some View {
        let copy = question.localized(language)
        let bookmarked = store.list.contains(question)
        return VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 0) {
                Text(String(format: "%02d", question.number))
                    .font(.title.bold()).foregroundStyle(Color.cojam)
                if savedOnly {
                    Text(question.closesAt, format: .dateTime.year().month().day())
                        .font(.caption.bold()).padding(.leading, 12)
                }
                Spacer()
                ShareLink(item: question.shareText(language)) {
                    Image(systemName: "square.and.arrow.up").frame(width: 44, height: 44)
                }.accessibilityLabel("share")
                Button { store.toggle(question) } label: {
                    Image(systemName: bookmarked ? "bookmark.fill" : "bookmark")
                        .foregroundStyle(Color.cojam).frame(width: 44, height: 44)
                }.accessibilityLabel(bookmarked ? Text("unsave") : Text("save"))
            }
            Text(verbatim: copy.title).font(.title2.bold()).fixedSize(horizontal: false, vertical: true)
            Divider()
            Text(verbatim: copy.rule).font(.body)
            if let outcome = question.outcome {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("result.title").font(.subheadline.bold())
                        Spacer()
                        Group {
                            if outcome == .yes { Text("result.yes") } else { Text("result.no") }
                        }
                        .font(.headline).padding(.vertical, 5).padding(.horizontal, 16)
                        .foregroundStyle(Color.white).background(Color.ink, in: Capsule())
                    }
                    if let result = question.briefing?[language] ?? question.briefing?["en"] {
                        Text(verbatim: result)
                    }
                }
                .padding().frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.paper, in: RoundedRectangle(cornerRadius: 14))
            } else if let time = copy.settle, !time.isEmpty {
                Label { Text(verbatim: time) } icon: { Image(systemName: "clock") }
                    .font(.subheadline).foregroundStyle(Color.cojam)
            }
            if savedOnly && question.closesAt <= Date.now && question.outcome == nil {
                Button("result.check") { Task { await store.checkResult(question) } }
                    .frame(minHeight: 44).foregroundStyle(Color.cojam).disabled(store.loading)
            }
        }
        .padding(20)
        .background {
            RoundedRectangle(cornerRadius: 24).fill(.white).shadow(color: Color.ink, radius: 0, y: 3)
        }
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(Color.ink, lineWidth: 1.5))
    }
}
