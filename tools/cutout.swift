import Vision; import CoreImage; import AppKit
let a = CommandLine.arguments; let ctx = CIContext()
for f in a.dropFirst(2) {
  let u = URL(fileURLWithPath: f); guard let ci = CIImage(contentsOf: u) else { print("no", f); continue }
  let h = VNImageRequestHandler(ciImage: ci); let r = VNGenerateForegroundInstanceMaskRequest()
  do { try h.perform([r]); guard let o = r.results?.first else { print("none", f); continue }
    let b = try o.generateMaskedImage(ofInstances: o.allInstances, from: h, croppedToInstancesExtent: false)
    let out = CIImage(cvPixelBuffer: b); let name = u.deletingPathExtension().lastPathComponent
    try ctx.writePNGRepresentation(of: out, to: URL(fileURLWithPath: a[1] + "/" + name + ".png"), format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
    print(name, o.allInstances.count, terminator: "; ")
  } catch { print("err", f, error) }
}
