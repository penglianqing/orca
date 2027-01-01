import Foundation
import NaturalLanguage

/// Smartisan-style "Big Bang" (大爆炸) native word tokenizer powered by Apple NaturalLanguage.
/// Pre-extracts URLs, emails, file paths, IPs/versions, and code identifiers intact before running
/// `NLTokenizer(unit: .word)` on remaining gaps. All token offsets are exact UTF-16 code-unit
/// indices into each paragraph's raw string so JS `String.prototype.slice(start, end)` reconstructs
/// original substrings byte-for-byte.
enum OrcaBigBangTokenizer {
  private struct RawToken {
    let text: String
    let start: Int
    let end: Int
  }

  private static let urlRegex = try? NSRegularExpression(
    pattern: #"https?://[^\s<>"'，。！？；：、（）【】《》]+"#,
    options: []
  )
  private static let emailRegex = try? NSRegularExpression(
    pattern: #"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"#,
    options: []
  )
  private static let absoluteOrRelativePathRegex = try? NSRegularExpression(
    pattern: #"(?<![A-Za-z0-9_.:/-])(?:~/|/|\.\.?/)[A-Za-z0-9._@+/-]+"#,
    options: []
  )
  private static let multiSegmentPathRegex = try? NSRegularExpression(
    pattern: #"(?<![A-Za-z0-9_.:/-])(?:[A-Za-z0-9_.-]+/)+[A-Za-z0-9_.-]+"#,
    options: []
  )
  private static let versionOrIpRegex = try? NSRegularExpression(
    pattern: #"\bv?\d+(?:\.\d+){1,3}(?::\d+)?\b"#,
    options: []
  )
  private static let codeIdentifierRegex = try? NSRegularExpression(
    pattern: #"(?<![A-Za-z0-9_.-])(?:[A-Za-z_][A-Za-z0-9]*(?:[_.-][A-Za-z0-9]+)+|[a-z]+[A-Z][A-Za-z0-9]*|[A-Z]{2,}[a-z][A-Za-z0-9]*|[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*)(?![A-Za-z0-9_.-])"#,
    options: []
  )

  private static let trailingUrlTrimChars = CharacterSet(charactersIn: ".,;:!?\"'”）】》")

  static func tokenize(_ input: String) -> [[String: Any]] {
    let normalized = input
      .replacingOccurrences(of: "\r\n", with: "\n")
      .replacingOccurrences(of: "\r", with: "\n")
    let lines = normalized.components(separatedBy: "\n")
    var paragraphs: [[String: Any]] = []
    paragraphs.reserveCapacity(lines.count)

    for (lineIndex, rawLine) in lines.enumerated() {
      if rawLine.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        continue
      }
      let tokens = tokenizeParagraph(rawLine)
      if tokens.isEmpty {
        continue
      }
      let tokenDicts: [[String: Any]] = tokens.enumerated().map { tokenIndex, token in
        [
          "id": "p\(lineIndex)-t\(tokenIndex)",
          "text": token.text,
          "start": token.start,
          "end": token.end,
        ]
      }
      paragraphs.append([
        "id": "p\(lineIndex)",
        "text": rawLine,
        "tokens": tokenDicts,
      ])
    }

    return paragraphs
  }

  private static func tokenizeParagraph(_ line: String) -> [RawToken] {
    let nsLine = line as NSString
    let totalLength = nsLine.length
    guard totalLength > 0 else { return [] }

    let atomicRanges = extractAtomicRanges(in: nsLine)
    var tokens: [RawToken] = []

    for range in atomicRanges {
      let piece = nsLine.substring(with: range)
      if !piece.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        tokens.append(RawToken(text: piece, start: range.location, end: range.location + range.length))
      }
    }

    var cursor = 0
    for range in atomicRanges {
      if range.location > cursor {
        let gapRange = NSRange(location: cursor, length: range.location - cursor)
        tokens.append(contentsOf: tokenizeGap(in: nsLine, range: gapRange))
      }
      cursor = max(cursor, range.location + range.length)
    }
    if cursor < totalLength {
      let tailRange = NSRange(location: cursor, length: totalLength - cursor)
      tokens.append(contentsOf: tokenizeGap(in: nsLine, range: tailRange))
    }

    // Only fall back to grapheme chips when the entire paragraph has no words or atomic tokens
    // (e.g. pure emoji/symbol lines), avoiding standalone trailing punctuation chips.
    if tokens.isEmpty {
      var idx = 0
      while idx < totalLength {
        let charRange = nsLine.rangeOfComposedCharacterSequence(at: idx)
        let piece = nsLine.substring(with: charRange)
        if !piece.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
          tokens.append(
            RawToken(
              text: piece,
              start: charRange.location,
              end: charRange.location + charRange.length
            )
          )
        }
        idx = charRange.location + charRange.length
      }
    }

    tokens.sort { lhs, rhs in
      if lhs.start != rhs.start {
        return lhs.start < rhs.start
      }
      return lhs.end < rhs.end
    }
    return tokens
  }

  private static func extractAtomicRanges(in nsLine: NSString) -> [NSRange] {
    let fullRange = NSRange(location: 0, length: nsLine.length)
    var occupied: [NSRange] = []

    let patterns: [(NSRegularExpression?, Bool)] = [
      (urlRegex, true),
      (emailRegex, false),
      (absoluteOrRelativePathRegex, false),
      (multiSegmentPathRegex, false),
      (versionOrIpRegex, false),
      (codeIdentifierRegex, false),
    ]

    for (regex, isUrl) in patterns {
      guard let regex else { continue }
      let matches = regex.matches(in: nsLine as String, options: [], range: fullRange)
      for match in matches {
        var range = match.range
        if isUrl {
          range = trimUrlTrailingPunctuation(nsLine: nsLine, range: range)
        }
        guard range.length > 0 else { continue }
        if !overlapsAny(range, occupied) {
          occupied.append(range)
        }
      }
    }

    occupied.sort { $0.location < $1.location }
    return occupied
  }

  private static func trimUrlTrailingPunctuation(nsLine: NSString, range: NSRange) -> NSRange {
    var length = range.length
    while length > 0 {
      let lastCharRange = nsLine.rangeOfComposedCharacterSequence(at: range.location + length - 1)
      let tail = nsLine.substring(with: lastCharRange)
      if tail == ")" || tail == "]" {
        let openChar: Character = tail == ")" ? "(" : "["
        let closeChar: Character = tail == ")" ? ")" : "]"
        let candidate = nsLine.substring(with: NSRange(location: range.location, length: length))
        let opens = candidate.filter { $0 == openChar }.count
        let closes = candidate.filter { $0 == closeChar }.count
        if closes > opens {
          length = lastCharRange.location - range.location
          continue
        }
        break
      }
      if tail.unicodeScalars.allSatisfy({ trailingUrlTrimChars.contains($0) }) {
        length = lastCharRange.location - range.location
      } else {
        break
      }
    }
    return NSRange(location: range.location, length: length)
  }

  private static func overlapsAny(_ candidate: NSRange, _ existing: [NSRange]) -> Bool {
    let candStart = candidate.location
    let candEnd = candidate.location + candidate.length
    for item in existing {
      let itemStart = item.location
      let itemEnd = item.location + item.length
      if candStart < itemEnd && itemStart < candEnd {
        return true
      }
    }
    return false
  }

  private static func tokenizeGap(in nsLine: NSString, range: NSRange) -> [RawToken] {
    let gapText = nsLine.substring(with: range)
    guard !gapText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
      return []
    }

    let tokenizer = NLTokenizer(unit: .word)
    tokenizer.string = gapText
    var results: [RawToken] = []

    tokenizer.enumerateTokens(in: gapText.startIndex..<gapText.endIndex) { tokenRange, _ in
      let word = String(gapText[tokenRange])
      if !word.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        let localRange = NSRange(tokenRange, in: gapText)
        results.append(
          RawToken(
            text: word,
            start: range.location + localRange.location,
            end: range.location + localRange.location + localRange.length
          )
        )
      }
      return true
    }

    return results
  }
}
