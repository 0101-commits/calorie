import ProteinRadarCore
import SwiftUI

struct SearchView: View {
    @Environment(Store.self) private var store
    @State private var query = Launch.screen == "search" ? "ㄷㄱㅅㅅ" : ""

    var body: some View {
        let results = Search.products(store.searchIndex, query)
        NavigationStack {
            List {
                LoadState()
                ForEach(results) { p in
                    NavigationLink(value: p.id) { ProductRow(product: p) }
                }
                if query.trimmingCharacters(in: .whitespaces).isEmpty {
                    Text("제품 이름, 브랜드, 분류를 적어 주세요. 초성만 적어도 됩니다.").foregroundStyle(Theme.ink2)
                } else if results.isEmpty, !store.products.isEmpty {
                    Text("검색 결과가 없습니다. 아직 등록되지 않은 상품일 수 있습니다.").foregroundStyle(Theme.ink2)
                }
            }
            .listStyle(.plain)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "닭가슴살, ㄷㄱㅅㅅ")
            .navigationTitle("찾기")
            .navigationDestination(for: String.self) { ProductView(id: $0) }
        }
    }
}
