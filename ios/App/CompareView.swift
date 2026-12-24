import ProteinRadarCore
import SwiftUI

/// 비교표. 어느 쪽이 낫다고 칠하지 않는다. 모르는 값이 이긴 것처럼 보이지 않게 하기 위해서다.
struct CompareView: View {
    @Environment(Store.self) private var store

    var body: some View {
        let items = store.compare.compactMap { store.full[$0] }
        NavigationStack {
            ScrollView {
                if items.isEmpty {
                    Text(store.compare.isEmpty ? "제품 상세에서 「비교 담기」를 누르면 여기서 나란히 봅니다." : (store.fullError ?? "불러오는 중입니다"))
                        .foregroundStyle(Theme.ink2).padding(24)
                } else {
                    table(items).padding(16)
                }
            }
            .navigationTitle("비교")
            .toolbar {
                if !store.compare.isEmpty { Button("비우기") { store.clearCompare() } }
            }
        }
    }

    private func table(_ items: [Product]) -> some View {
        Grid(alignment: .topLeading, horizontalSpacing: 10, verticalSpacing: 10) {
            GridRow {
                Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
                ForEach(items) { p in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(p.brand).font(.caption).foregroundStyle(Theme.ink2)
                        Text(p.name).font(.footnote.weight(.semibold))
                        Button { store.toggleCompare(p.id) } label: {
                            Text("빼기").font(.footnote).frame(minWidth: 44, minHeight: 44, alignment: .leading)
                        }
                        .accessibilityLabel("\(p.name) 빼기")
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            Divider()
            GridRow {
                label("등급")
                ForEach(items) { GradeStamp(product: $0, size: 32) }
            }
            row("가격", items) { Format.price($0) }
            row("PPR", items) { $0.ppr.map(Format.number) ?? "—" }
            row("CPD", items) { $0.cpd.map(Format.number) ?? "—" }
            row("NPI", items) { $0.npi.map(Format.number) ?? "—" }
            row("단백질", items) { Format.value($0.protein_g, $0.protein_g_status, "g") }
            row("열량", items) { Format.value($0.kcal, $0.kcal_status, "kcal") }
            row("나트륨", items) { Format.value($0.sodium_mg, $0.sodium_mg_status, "mg") }
            row("확인일", items) { $0.verified_at ?? "—" }
        }
    }

    private func label(_ text: String) -> some View {
        Text(text).font(.footnote).foregroundStyle(Theme.ink2).gridColumnAlignment(.leading)
    }

    private func row(_ name: String, _ items: [Product], _ value: @escaping (Product) -> String) -> some View {
        GridRow {
            label(name)
            ForEach(items) { p in
                Text(value(p)).font(.subheadline.monospacedDigit()).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}
