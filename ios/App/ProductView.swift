import ProteinRadarCore
import SwiftUI

/// 제품 상세. 저장된 판정을 보여 주기만 한다.
struct ProductView: View {
    @Environment(Store.self) private var store
    let id: String
    @State private var isFullWarning = false

    var body: some View {
        ScrollView {
            if let p = store.full[id] {
                VStack(alignment: .leading, spacing: 20) {
                    head(p)
                    if p.isHeld { hold(p) }
                    metrics(p)
                    if !p.isHeld { why(p) }
                    washing(p)
                    clean(p)
                    nutrition(p)
                    source(p)
                    compareButton(p)
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
            } else if let error = store.fullError {
                VStack(spacing: 12) {
                    Text(error)
                    Button("다시 시도") { Task { await store.loadFull() } }.frame(minHeight: 44)
                }
                .padding(20)
            } else {
                ProgressView().frame(maxWidth: .infinity, minHeight: 300)
            }
        }
        .foregroundStyle(Theme.ink)
        .navigationTitle("제품")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func head(_ p: Product) -> some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 4) {
                Text("\(p.brand), \(Format.channel(p.channel)), \(p.category)").font(.subheadline).foregroundStyle(Theme.ink2)
                Text(p.name).font(.title2.bold())
                Text(Format.price(p)).font(.title3)
            }
            Spacer()
            GradeStamp(product: p, size: 60)
        }
    }

    private func hold(_ p: Product) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("등급을 매기지 않았습니다").font(.headline)
            Text("\(Format.holdReason(p.grade_hold_reason)). 감점이 없는 것과 정보가 없는 것은 다르므로, 확인되지 않은 값으로 등급을 만들지 않습니다.")
                .font(.subheadline)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.brandWeak, in: RoundedRectangle(cornerRadius: 14))
    }

    private func metrics(_ p: Product) -> some View {
        HStack(spacing: 8) {
            metric("PPR 가성비", p.ppr, "g / 1,000원", p.ppr_grade)
            metric("CPD 다이어트", p.cpd, "g / 100kcal", p.cpd_grade)
            metric("NPI 실질단백", p.npi, "보정 g", p.isHeld ? nil : p.npi_grade)
        }
    }

    private func metric(_ title: String, _ value: Double?, _ unit: String, _ grade: String?) -> some View {
        VStack(spacing: 4) {
            Text(title).font(.caption).foregroundStyle(Theme.ink2)
            Text(value.map(Format.number) ?? "—").font(.title2.bold().monospacedDigit())
            Text(unit).font(.caption2).foregroundStyle(Theme.ink2)
            Tag(grade.map { "\($0)등급" } ?? "보류", Theme.grade(grade))
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
        .background(Theme.bg, in: RoundedRectangle(cornerRadius: 12))
        .accessibilityElement(children: .combine)
    }

    private func why(_ p: Product) -> some View {
        section("이 등급이 나온 이유") {
            Text("PPR \(p.ppr_grade ?? "—"), CPD \(p.cpd_grade ?? "—"), NPI \(p.npi_grade ?? "—"), 평균 \(p.grade_avg.map(Format.number) ?? "—"), 종합 \(p.grade ?? "—")")
            if p.pw_tier == "washing" { Text("워싱 판정으로 1단계 강등").foregroundStyle(Theme.bad) }
            let penalties = p.penalties ?? []
            Text("감점 요인: " + (penalties.isEmpty ? "감점 없음" : penalties.map {
                "\($0.label) -\($0.deduction.map(Format.number) ?? "—")" + ($0.estimated == true ? "(추정)" : "")
            }.joined(separator: ", ")))
            if let u = p.penalty_unresolved, !u.isEmpty {
                Text("확인되지 않아 판정하지 못한 항목: \(u.map(Format.field).joined(separator: ", "))").foregroundStyle(Theme.ink2)
            }
        }
    }

    private func washing(_ p: Product) -> some View {
        section("워싱 판독") {
            if (p.pw_tier ?? "").isEmpty {
                Text("단백질을 내세운 표기가 없어 판독 대상이 아닙니다. 단백질이 적다는 뜻은 아닙니다.")
            } else {
                Text("\(p.pw_label ?? ""), \(p.pw.map(Format.number) ?? "—")점").fontWeight(.semibold)
                let rows = (p.pw_breakdown ?? []).filter { $0.code != "W1" && $0.score > 0 }
                if rows.isEmpty { Text("법적 고단백 기준을 충족하고 감점 조항에 걸리지 않았습니다.") }
                ForEach(rows, id: \.code) { Text("\($0.reason) (+\(Format.number($0.score)))") }
            }
        }
    }

    private func clean(_ p: Product) -> some View {
        section("원재료와 첨가물") {
            if let r = p.clean_report {
                Text("안심 \(p.clean_score.map(Format.number) ?? "—")점, \(r.tierLabel ?? "")").fontWeight(.semibold)
                if let s = r.stats {
                    Text("안심 \(s.goodCount), 일반 \(s.neutralCount), 주의 \(s.cautionCount), 기피 \(s.badCount)")
                }
                ForEach(["sweetener", "protein", "fat", "additive"], id: \.self) { key in
                    if let t = r.teardowns?[key] {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(t.title ?? "").fontWeight(.semibold)
                            Text(t.desc ?? "").foregroundStyle(Theme.ink2)
                        }
                    }
                }
                DisclosureGroup("전성분 원재료 \(r.tokens?.count ?? 0)종") {
                    Text((r.tokens ?? []).map(\.name).joined(separator: ", ")).frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(minHeight: 44)
            } else {
                Text("원재료 미확보. 성분을 추정해 보여 주지 않습니다.")
            }
        }
    }

    private func nutrition(_ p: Product) -> some View {
        let serving = p.serving_g.map { "\(Format.number($0))g" + (p.serving_g_status == "estimated" ? "(추정)" : "") } ?? "—"
        let rows: [(String, Double?, String?, String)] = [
            ("열량", p.kcal, p.kcal_status, "kcal"), ("단백질", p.protein_g, p.protein_g_status, "g"),
            ("탄수화물", p.carb_g, p.carb_g_status, "g"), ("당류", p.sugar_g, p.sugar_g_status, "g"),
            ("지방", p.fat_g, p.fat_g_status, "g"), ("포화지방", p.sat_fat_g, p.sat_fat_g_status, "g"),
            ("트랜스지방", p.trans_fat_g, p.trans_fat_g_status, "g"), ("나트륨", p.sodium_mg, p.sodium_mg_status, "mg"),
            ("식이섬유", p.fiber_g, p.fiber_g_status, "g"),
        ]
        return section("영양정보, 1회 제공량 \(serving)") {
            ForEach(rows, id: \.0) { name, value, status, unit in
                HStack {
                    Text(name)
                    Spacer()
                    Text(Format.value(value, status, " " + unit)).monospacedDigit()
                }
                .accessibilityElement(children: .combine)
            }
            Text("「—」는 아직 확보하지 못한 값입니다. 0이 아닙니다.").font(.footnote).foregroundStyle(Theme.ink2)
        }
    }

    private func source(_ p: Product) -> some View {
        section("출처") {
            Text("\(p.source_type ?? "—"), 확인일 \(p.verified_at ?? "—"), 룰 \(p.rule_version ?? "—")")
            if let s = p.source_url, let url = URL(string: s), url.scheme?.hasPrefix("http") == true {
                Link("원본 보기", destination: url).frame(minHeight: 44)
            }
            Text("정보 제공이 목적이며 의학적 조언을 대신하지 않습니다.").font(.footnote).foregroundStyle(Theme.ink2)
        }
    }

    private func compareButton(_ p: Product) -> some View {
        let on = store.compare.contains(p.id)
        return VStack(spacing: 6) {
            Button {
                if !store.toggleCompare(p.id) { isFullWarning = true }
            } label: {
                Text(on ? "비교함에서 빼기" : "비교 담기 (최대 3개)").frame(maxWidth: .infinity, minHeight: 36)
            }
            .buttonStyle(.borderedProminent)
            if isFullWarning, !on { Text("비교함에는 3개까지 담을 수 있습니다.").font(.footnote).foregroundStyle(Theme.bad) }
        }
    }

    private func section<C: View>(_ title: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Divider()
            Text(title).font(.headline).padding(.top, 4)
            content().font(.subheadline)
        }
    }
}
