import ProteinRadarCore
import SwiftUI

/// 색과 모양. 값의 원본은 웹의 css/app.css 다.
enum Theme {
    static let brand = Color(hex: 0xC2410C)
    static let brandWeak = Color(hex: 0xFFEDD5)
    static let bg = Color(hex: 0xF8FAFC)
    static let ink = Color(hex: 0x0F172A)
    static let ink2 = Color(hex: 0x475569)
    static let line = Color(hex: 0xE2E8F0)
    static let good = Color(hex: 0x047857)
    static let info = Color(hex: 0x2563EB)
    static let warn = Color(hex: 0xB45309)
    static let bad = Color(hex: 0xDC2626)

    static func grade(_ g: String?) -> Color {
        switch g {
        case "A": good
        case "B": info
        case "C": warn
        case "D": bad
        default: Color(hex: 0x64748B)
        }
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

/// 등급 도장. 보류는 "?"
struct GradeStamp: View {
    let product: Product
    var size: CGFloat = 40
    var body: some View {
        let g = product.isHeld ? nil : product.grade
        Text(g ?? "?")
            .font(.system(size: size * 0.5, weight: .heavy, design: .rounded))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Theme.grade(g), in: RoundedRectangle(cornerRadius: size * 0.28))
            .accessibilityLabel(product.isHeld || g == nil ? "등급 보류" : "종합 \(g!)등급")
    }
}

struct Tag: View {
    let text: String
    var color = Theme.ink2
    init(_ text: String, _ color: Color = Theme.ink2) { self.text = text; self.color = color }
    var body: some View {
        Text(text).font(.caption2.weight(.semibold)).foregroundStyle(color)
            .padding(.horizontal, 6).padding(.vertical, 3)
            .background(color.opacity(0.1), in: Capsule())
    }
}

struct Chip: View {
    let title: String
    let on: Bool
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(on ? .semibold : .regular))
                .foregroundStyle(on ? .white : Theme.ink)
                .padding(.horizontal, 14)
                .frame(minHeight: 36)
                .background(on ? Theme.brand : Color.white, in: Capsule())
                .overlay(Capsule().stroke(on ? .clear : Theme.line))
                .frame(minHeight: 44)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

struct ProductRow: View {
    @Environment(Store.self) private var store
    let product: Product
    var sort: RankingSort = .ppr

    var body: some View {
        let p = product
        HStack(alignment: .top, spacing: 12) {
            GradeStamp(product: p)
            VStack(alignment: .leading, spacing: 4) {
                Text("\(p.brand), \(Format.channel(p.channel))").font(.caption).foregroundStyle(Theme.ink2)
                Text(p.name).font(.body.weight(.semibold)).foregroundStyle(Theme.ink)
                Text("\(Format.price(p)), 단백질 \(Format.value(p.protein_g, p.protein_g_status, "g"))")
                    .font(.subheadline).foregroundStyle(Theme.ink)
                Text(metrics).font(.footnote.monospacedDigit()).foregroundStyle(Theme.ink2)
                HStack(spacing: 4) {
                    if p.isHeld { Tag("정보 부족, 등급 보류") }
                    else if p.pw_tier == "washing" { Tag("워싱 의심 \(p.pw.map(Format.number) ?? "")점", Theme.bad) }
                    else if p.pw_tier == "conditional" { Tag("조건부", Theme.warn) }
                    else if p.pw_tier == "verified" { Tag("검증 고단백", Theme.good) }
                    if p.clean_tier == "clean" { Tag("안심 원료", Theme.good) }
                    else if p.clean_tier == "warning" { Tag("첨가물 주의", Theme.warn) }
                    else if p.clean_tier == "unknown" { Tag("원재료 미확보") }
                    if Ranking.staleness(p, meta: store.meta) == .stale { Tag("확인한 지 오래됨") }
                }
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    private var metrics: String {
        func n(_ v: Double?) -> String { v.map(Format.number) ?? "—" }
        if sort == .per100g {
            let per = Ranking.pricePer100g(product).map { "\(Format.number(Double($0)))원" } ?? "—"
            return "100g당 \(per), CPD \(n(product.cpd)), NPI \(n(product.npi))"
        }
        return "PPR \(n(product.ppr)), CPD \(n(product.cpd)), NPI \(n(product.npi))"
    }
}

/// 받는 중과 실패
struct LoadState: View {
    @Environment(Store.self) private var store
    var body: some View {
        if let error = store.error {
            VStack(alignment: .leading, spacing: 8) {
                Text(error)
                Button("다시 시도") { Task { await store.load() } }.fontWeight(.semibold).frame(minHeight: 44)
            }
        } else if store.products.isEmpty {
            ProgressView().frame(maxWidth: .infinity, minHeight: 200)
        }
    }
}
