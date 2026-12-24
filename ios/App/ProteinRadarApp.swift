import ProteinRadarCore
import SwiftUI

@main
struct ProteinRadarApp: App {
    @State private var store = Store()

    var body: some Scene {
        WindowGroup {
            MainTabs()
                .environment(store)
                .tint(Theme.brand)
                .preferredColorScheme(.light)
        }
    }
}

enum Tab: String { case home, search, compare }

/// 실행 값. `-demo YES -screen product` 면 견본 자료로 그 화면을 바로 연다(tools/shots.sh).
enum Launch {
    static let demo = UserDefaults.standard.bool(forKey: "demo")
    static let screen: String? = demo ? UserDefaults.standard.string(forKey: "screen") : nil
}

struct MainTabs: View {
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var phase
    @State private var tab: Tab = Launch.screen.flatMap(Tab.init) ?? .home

    var body: some View {
        TabView(selection: $tab) {
            HomeView().tabItem { Label("등급", systemImage: "list.number") }.tag(Tab.home)
            SearchView().tabItem { Label("찾기", systemImage: "magnifyingglass") }.tag(Tab.search)
            CompareView().tabItem { Label("비교", systemImage: "square.split.2x1") }.badge(store.compare.count).tag(Tab.compare)
        }
        .task(id: phase) {
            if phase == .active { await store.load() }
        }
    }
}

@MainActor @Observable
final class Store {
    let api = RadarAPI(demo: Launch.demo)
    private(set) var products: [Product] = []
    private(set) var searchIndex: [SearchEntry] = []
    private(set) var full: [String: Product] = [:]
    private(set) var meta: DataMeta?
    private(set) var error: String?
    private(set) var fullError: String?
    /// 비교함. 최대 3개
    private(set) var compare: [String] = []

    func load() async {
        do {
            let list = try await api.index()
            meta = (try? await api.meta()) ?? meta
            products = list
            searchIndex = Search.index(list)
            error = nil
            if Launch.screen == "compare", compare.isEmpty { compare = list.prefix(3).map(\.id) }
        } catch is CancellationError {
        } catch { self.error = error.localizedDescription }
        await loadFull()
    }

    func loadFull() async {
        do {
            let list = try await api.full()
            full = Dictionary(list.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
            fullError = nil
        } catch is CancellationError {
        } catch { fullError = error.localizedDescription }
    }

    /// 담거나 뺀다. 꽉 찼으면 false
    @discardableResult
    func toggleCompare(_ id: String) -> Bool {
        if let i = compare.firstIndex(of: id) {
            compare.remove(at: i)
        } else {
            if compare.count >= 3 { return false }
            compare.append(id)
        }
        return true
    }

    func clearCompare() { compare = [] }
}
