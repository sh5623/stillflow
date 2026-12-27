import AppKit
import Darwin
import ImageIO
import UniformTypeIdentifiers

enum AgentPicture {
  static let types = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"].compactMap
  { UTType(mimeType: $0) }
  static let maxSource = 10 * 1024 * 1024
  static let maxUpload = 2 * 1024 * 1024

  static func read(_ url: URL, limit: Int) throws -> Data {
    let fd = open(url.path, O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK)
    guard fd >= 0 else { throw ContinuityError.image }
    let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    defer { try? file.close() }
    var meta = stat()
    guard fstat(fd, &meta) == 0, (meta.st_mode & S_IFMT) == S_IFREG,
      meta.st_size > 0, meta.st_size <= limit, let data = try file.read(upToCount: limit + 1),
      data.count <= limit
    else { throw ContinuityError.image }
    return data
  }

  // Decode a single frame at a bounded size; write only freshly rendered pixels.
  static func png(_ data: Data, side: Int = 512) throws -> Data {
    guard data.count <= maxSource, side == 512 || side == 128,
      let source = CGImageSourceCreateWithData(data as CFData, nil),
      let id = CGImageSourceGetType(source) as String?,
      types.contains(where: { $0.identifier == id }),
      let meta = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = meta[kCGImagePropertyPixelWidth] as? Int,
      let height = meta[kCGImagePropertyPixelHeight] as? Int,
      min(width, height) >= 128, max(width, height) <= 32768, width * height <= 100_000_000
    else { throw ContinuityError.image }
    let sample = min(4096, side * max(width, height) / min(width, height) + 1)
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: sample,
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
      let space = CGColorSpace(name: CGColorSpace.sRGB),
      let canvas = CGContext(
        data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: space,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { throw ContinuityError.image }
    let edge = min(image.width, image.height)
    guard
      let cropped = image.cropping(
        to: CGRect(
          x: (image.width - edge) / 2, y: (image.height - edge) / 2, width: edge, height: edge))
    else { throw ContinuityError.image }
    canvas.interpolationQuality = .high
    canvas.draw(cropped, in: CGRect(x: 0, y: 0, width: side, height: side))
    let output = NSMutableData()
    guard let square = canvas.makeImage(),
      let dest = CGImageDestinationCreateWithData(output, UTType.png.identifier as CFString, 1, nil)
    else { throw ContinuityError.image }
    CGImageDestinationAddImage(dest, square, nil)
    guard CGImageDestinationFinalize(dest), output.length <= maxUpload else {
      throw ContinuityError.image
    }
    return output as Data
  }

  static func preview(_ data: Data) throws -> String {
    "data:image/png;base64," + (try png(data, side: 128)).base64EncodedString()
  }
}
