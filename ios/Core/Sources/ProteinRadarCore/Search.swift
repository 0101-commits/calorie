import Foundation

// 원본: js/search.js (초성, 1~2자 오타 허용)

public struct SearchEntry: Sendable {
    public let product: Product
    let name: [Character]
    let brand: String
    let category: String
    let choName: [Character]
    let choBrand: String
    let full: String
}

public enum Search {
    static let cho: [Character] = Array("ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ")

    public static func choseong(_ s: String) -> String {
        String(s.map { ch -> Character in
            guard ch.unicodeScalars.count == 1, let c = ch.unicodeScalars.first?.value, (0xAC00...0xD7A3).contains(c) else { return ch }
            return cho[Int(c - 0xAC00) / 588]
        })
    }

    /// 공백과 기호를 빼고 소문자로
    static func normalize(_ s: String) -> String {
        let drop: Set<Character> = ["-", "_", ".", ",", "'", "\"", "(", ")", "[", "]", "{", "}", "·", "+"]
        return s.lowercased().filter { !$0.isWhitespace && !drop.contains($0) }
    }

    public static func index(_ products: [Product]) -> [SearchEntry] {
        products.map { p in
            let name = normalize(p.name), brand = normalize(p.brand), category = normalize(p.category)
            return SearchEntry(product: p, name: Array(name), brand: brand, category: category,
                               choName: Array(normalize(choseong(p.name))), choBrand: normalize(choseong(p.brand)),
                               full: brand + name + category)
        }
    }

    static func distance(_ a: [Character], _ b: [Character]) -> Int {
        if a.isEmpty { return b.count }
        if b.isEmpty { return a.count }
        var row = Array(0...a.count)
        for i in 1...b.count {
            var diagonal = row[0]
            row[0] = i
            for j in 1...a.count {
                let next = b[i - 1] == a[j - 1] ? diagonal : min(diagonal, row[j - 1], row[j]) + 1
                diagonal = row[j]
                row[j] = next
            }
        }
        return row[a.count]
    }

    public static func products(_ index: [SearchEntry], _ query: String, limit: Int = 30) -> [Product] {
        let raw = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if raw.isEmpty { return [] }
        let q = normalize(raw), chars = Array(q), n = chars.count
        if n == 0 { return [] }
        let compact = raw.filter { !$0.isWhitespace }
        let onlyCho = !compact.isEmpty && compact.unicodeScalars.allSatisfy { (0x3131...0x314E).contains($0.value) }

        func score(_ e: SearchEntry) -> Int {
            if onlyCho {
                if e.choName.starts(with: chars) { return 100 - (e.choName.count - n) }
                if String(e.choName).contains(q) { return 70 }
                if e.choBrand.contains(q) { return 60 }
                return n >= 3 && distance(Array(e.choName.prefix(n)), chars) <= 1 ? 35 : 0
            }
            if e.name.starts(with: chars) { return 100 - (e.name.count - n) }
            if String(e.name).contains(q) { return 80 }
            if e.brand.contains(q) { return 70 }
            if e.category.contains(q) { return 60 }
            if e.full.contains(q) { return 50 }
            guard n >= 2 else { return 0 }
            let d = distance(Array(e.name.prefix(n)), chars)
            if d <= 1 { return 40 - d * 10 }
            return d <= 2 && n >= 4 ? 20 : 0
        }
        var hits: [(score: Int, at: Int, p: Product)] = []
        for (i, e) in index.enumerated() {
            let s = score(e)
            if s > 0 { hits.append((s, i, e.product)) }
        }
        return hits.sorted { $0.score != $1.score ? $0.score > $1.score : $0.at < $1.at }.prefix(limit).map(\.p)
    }
}
