import ProteinRadarCore
import SwiftUI

/// 등급 목록. 웹의 랭킹 화면
struct HomeView: View {
    @Environment(Store.self) private var store
    @State private var mode = RankingMode.store
    @State private var sort = RankingSort.ppr
    @State private var filter = RankingFilter.all
    @State private var path: [String] = []

    var body: some View {
        let list = Ranking.list(store.products, mode: mode, sort: sort, filter: filter, meta: store.meta)
        NavigationStack(path: $path) {
            List {
                VStack(alignment: .leading, spacing: 8) {
                    Picker("비교 기준", selection: $mode) {
                        ForEach(RankingMode.allCases, id: \.self) { Text($0.label).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    Text(mode.note).font(.footnote).foregroundStyle(Theme.ink2)
                    chips(mode.sorts.map { ($0, $0.label) }, $sort)
                    chips(RankingFilter.allCases.map { ($0, $0.label) }, $filter)
                    Text("\(sort.tip) \(list.count)건").font(.footnote).foregroundStyle(Theme.ink2)
                }
                .listRowSeparator(.hidden)
                LoadState()
                ForEach(list) { p in
                    NavigationLink(value: p.id) { ProductRow(product: p, sort: sort) }
                }
                if !store.products.isEmpty, list.isEmpty { Text("조건에 맞는 메뉴가 없습니다.").foregroundStyle(Theme.ink2) }
            }
            .listStyle(.plain)
            .navigationTitle("프로틴레이더")
            .refreshable { await store.load() }
            .navigationDestination(for: String.self) { ProductView(id: $0) }
            .onChange(of: mode) { _, m in
                if !m.sorts.contains(sort) { sort = m.sorts[0] }
            }
            .onChange(of: store.products.count, initial: true) { _, _ in
                if Launch.screen == "product", path.isEmpty, let p = sample { path = [p] }
            }
        }
    }

    /// 견본 화면용: 원재료가 있는 제품
    private var sample: String? {
        (store.products.first { $0.clean_tier != "unknown" && !$0.isHeld } ?? store.products.first)?.id
    }

    private func chips<T: Hashable>(_ items: [(T, String)], _ selection: Binding<T>) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(items, id: \.0) { value, title in
                    Chip(title: title, on: selection.wrappedValue == value) { selection.wrappedValue = value }
                }
            }
        }
    }
}
