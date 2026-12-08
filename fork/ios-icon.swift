// Recolours the app icon for the fork's iPhone app: the hue turns half a circle,
// so the blue mark turns orange and the icon is told apart from the official one.
// Usage: swift fork/ios-icon.swift <in.png> <out.png>
import CoreImage
import Foundation

let arguments = CommandLine.arguments
guard arguments.count == 3 else {
  FileHandle.standardError.write("usage: swift ios-icon.swift <in.png> <out.png>\n".data(using: .utf8)!)
  exit(2)
}
let input = URL(fileURLWithPath: arguments[1])
let output = URL(fileURLWithPath: arguments[2])
guard let image = CIImage(contentsOf: input) else {
  FileHandle.standardError.write("cannot read \(input.path)\n".data(using: .utf8)!)
  exit(1)
}
let turned = image.applyingFilter("CIHueAdjust", parameters: [kCIInputAngleKey: Float.pi])
let context = CIContext()
let space = CGColorSpace(name: CGColorSpace.sRGB)!
do {
  try context.writePNGRepresentation(of: turned, to: output, format: .RGBA8, colorSpace: space)
} catch {
  FileHandle.standardError.write("cannot write \(output.path): \(error)\n".data(using: .utf8)!)
  exit(1)
}
