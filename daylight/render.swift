// One short-lived process per transition. Decode and crop each source just once.
import Foundation
import CoreGraphics
import ImageIO

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}

let args = CommandLine.arguments
guard (10...11).contains(args.count),
      let width = Int(args[1]), let height = Int(args[2]),
      let quality = Double(args[4]), (1...100).contains(quality),
      ["cover", "contain"].contains(args[5]),
      let steps = Int(args[6]), let first = Int(args[7]), let last = Int(args[8]),
      steps >= 0, steps < Int.max, first >= 1, first <= last, last <= steps + 1,
      first > steps || args.count == 11,
      (1...8192).contains(width), (1...8192).contains(height) else {
    fail("usage: render WIDTH HEIGHT OUTDIR QUALITY FIT STEPS FIRST LAST DESTINATION [SOURCE]")
}
let output = URL(fileURLWithPath: args[3], isDirectory: true)
let rect = CGRect(x: 0, y: 0, width: width, height: height)
let space = CGColorSpace(name: CGColorSpace.sRGB)!

func zoomFor(_ w: Int, _ h: Int) -> CGFloat {
    let x = rect.width / CGFloat(w), y = rect.height / CGFloat(h)
    return args[5] == "cover" ? max(x, y) : min(x, y)
}

func canvas() -> CGContext {
    guard let context = CGContext(data: nil, width: width, height: height,
        bitsPerComponent: 8, bytesPerRow: 0, space: space,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else {
        fail("Could not allocate a bitmap")
    }
    return context
}

func load(_ path: String) -> CGImage {
    let url = URL(fileURLWithPath: path)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let w = info[kCGImagePropertyPixelWidth] as? Int,
          let h = info[kCGImagePropertyPixelHeight] as? Int, min(w, h) > 0 else {
        fail("Cannot read \(path)")
    }
    let rotated = (info[kCGImagePropertyOrientation] as? Int ?? 1) >= 5
    let scale = rotated ? zoomFor(h, w) : zoomFor(w, h)
    let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: ceil(CGFloat(max(w, h)) * min(scale, 1))
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
        fail("Cannot decode \(path)")
    }
    let context = canvas()
    let zoom = zoomFor(image.width, image.height)
    let x = ceil(CGFloat(image.width) * zoom), y = ceil(CGFloat(image.height) * zoom)
    context.interpolationQuality = .high
    context.fill(rect)
    context.draw(image, in: CGRect(x: floor((rect.width - x) / 2),
                                  y: floor((rect.height - y) / 2), width: x, height: y))
    return context.makeImage()!
}

func write(_ image: CGImage, _ index: Int) {
    let url = output.appendingPathComponent("\(index).jpg")
    guard let file = CGImageDestinationCreateWithURL(url as CFURL, "public.jpeg" as CFString, 1, nil)
    else { fail("Cannot create \(url.path)") }
    CGImageDestinationAddImage(file, image, [kCGImageDestinationLossyCompressionQuality: quality / 100] as CFDictionary)
    if !CGImageDestinationFinalize(file) { fail("Cannot write \(url.path)") }
}

let destination = load(args[9])
if first <= steps {
    let source = load(args[10])
    let context = canvas()
    for index in first...min(steps, last) {
        autoreleasepool {
            context.setAlpha(1)
            context.draw(source, in: rect)
            context.setAlpha(CGFloat(index) / CGFloat(steps + 1))
            context.draw(destination, in: rect)
            write(context.makeImage()!, index)
        }
    }
}
if last == steps + 1 { write(destination, last) }
