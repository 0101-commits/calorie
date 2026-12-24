import Foundation

// 원본: js/app.js 의 랭킹과 표시 규칙. 등급과 지표는 다시 계산하지 않는다.

/// 비교 기준이 다른 채널은 같은 목록에 섞지 않는다.
public enum RankingMode: String, CaseIterable, Sendable {
    case store, stock
    public var label: String { self == .store ? "지금 매장에서" : "미리 쟁여두기" }
    public var note: String { self == .store ? "편의점, 프랜차이즈. 1개 판매 단위 가격 기준" : "마트, 온라인. 단백질 100g당 가격 기준" }
    public var channels: [String] { self == .store ? ["cvs", "fr"] : ["mart", "online"] }
    public var sorts: [RankingSort] { self == .store ? [.ppr, .cpd, .npi] : [.per100g, .cpd, .npi] }
}

public enum RankingSort: String, CaseIterable, Sendable {
    case ppr, per100g, cpd, npi
    public var label: String {
        switch self {
        case .ppr: "가성비"
        case .per100g: "100g당 가격"
        case .cpd: "다이어트 밀도"
        case .npi: "실질 단백질"
        }
    }
    public var tip: String {
        switch self {
        case .ppr: "1,000원당 단백질(g)이 많은 순서입니다."
        case .per100g: "단백질 100g당 가격이 낮은 순서입니다."
        case .cpd: "100kcal당 단백질(g)이 많은 순서입니다."
        case .npi: "원물 품질과 감점을 반영한 보정 단백질(g) 순서입니다."
        }
    }
}

public enum RankingFilter: String, CaseIterable, Sendable {
    case all, top, verified, clean, under5k, altSweetener, fastAbsorb, hold
    public var label: String {
        switch self {
        case .all: "전체"
        case .top: "A, B 등급"
        case .verified: "검증 고단백"
        case .clean: "안심 원료"
        case .under5k: "5천원 이하"
        case .altSweetener: "대체당"
        case .fastAbsorb: "빠른 흡수"
        case .hold: "정보 부족만"
        }
    }
}

public enum Staleness: Sendable { case fresh, stale, excluded, unknown }

public enum Ranking {
    static let seoul: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Asia/Seoul")!
        return c
    }()

    public static func staleness(_ p: Product, meta: DataMeta?, now: Date = Date()) -> Staleness {
        let parts = (p.verified_at ?? "").split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, let d = seoul.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) else { return .unknown }
        let days = Int((now.timeIntervalSince(d) / 86400).rounded(.down))
        let s = meta?.rules_snapshot?.staleness
        if days >= s?.rank_exclude_days ?? 180 { return .excluded }
        return days >= s?.stale_days ?? 90 ? .stale : .fresh
    }

    /// 단백질 100g당 가격(원). 가격이나 단백질을 모르면 nil
    public static func pricePer100g(_ p: Product) -> Int? {
        guard let protein = p.protein_g, protein > 0, let price = p.price_krw, price > 0 else { return nil }
        return Int((price / protein * 100).rounded())
    }

    public static func list(_ all: [Product], mode: RankingMode, sort: RankingSort, filter: RankingFilter,
                            meta: DataMeta?, now: Date = Date()) -> [Product] {
        let kept = all.filter { p in
            guard mode.channels.contains(p.channel), p.isHeld == (filter == .hold),
                  staleness(p, meta: meta, now: now) != .excluded else { return false }
            switch filter {
            case .all, .hold: return true
            case .top: return p.grade == "A" || p.grade == "B"
            case .verified: return p.pw_tier == "verified"
            case .clean: return p.clean_tier == "clean"
            case .under5k: return p.price_krw.map { $0 <= 5000 } ?? false
            case .altSweetener: return p.sweetener_group == "alternative"
            case .fastAbsorb: return p.absorption == "fast"
            }
        }
        // 작을수록 앞. 모르는 값은 맨 뒤.
        func key(_ p: Product) -> Double {
            switch sort {
            case .per100g: pricePer100g(p).map(Double.init) ?? .infinity
            case .ppr: p.ppr.map { -$0 } ?? .infinity
            case .cpd: p.cpd.map { -$0 } ?? .infinity
            case .npi: p.npi.map { -$0 } ?? .infinity
            }
        }
        return kept.enumerated().map { (i: $0.offset, key: key($0.element), p: $0.element) }
            .sorted { $0.key != $1.key ? $0.key < $1.key : $0.i < $1.i }
            .map(\.p)
    }
}

/// 화면에 적는 말
public enum Format {
    /// 3.0 → "3", 6.9 → "6.9", 1234 → "1,234"
    public static func number(_ v: Double) -> String {
        v.formatted(.number.locale(Locale(identifier: "ko_KR")).precision(.fractionLength(0...2)))
    }

    /// 모르는 값은 0 이 아니라 "—"
    public static func value(_ v: Double?, _ status: String?, _ unit: String) -> String {
        guard let v, status != "unknown" else { return "—" }
        return number(v) + unit
    }

    public static func price(_ p: Product) -> String {
        guard p.price_krw_status != "unknown", let v = p.price_krw else { return "가격 미확인" }
        return "\(number(v))원" + (p.price_krw_status == "estimated" ? "(추정)" : "")
    }

    public static func channel(_ c: String) -> String {
        ["cvs": "편의점", "fr": "프랜차이즈", "mart": "마트", "online": "온라인"][c] ?? "기타"
    }

    static let fields = ["kcal": "열량", "protein_g": "단백질", "price_krw": "가격", "sodium_mg": "나트륨",
                         "sat_fat_g": "포화지방", "sugar_g": "당류", "trans_fat_g": "트랜스지방", "fiber_g": "식이섬유",
                         "cooking": "조리법", "serving_g": "제공량"]
    public static func field(_ f: String) -> String { fields[f] ?? f }

    /// 등급을 보류한 까닭
    public static func holdReason(_ r: HoldReason?) -> String {
        var parts: [String] = []
        if let m = r?.missing_required, !m.isEmpty { parts.append("\(m.map(field).joined(separator: ", ")) 값이 실측이 아님") }
        if let u = r?.unknown_penalty_inputs, !u.isEmpty { parts.append("\(u.map(field).joined(separator: ", ")) 정보 없음") }
        return parts.isEmpty ? "판정에 필요한 값이 부족합니다" : parts.joined(separator: ", ")
    }
}
