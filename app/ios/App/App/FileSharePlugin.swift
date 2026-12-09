import Capacitor
import UIKit

@objc(FileSharePlugin)
public class FileSharePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FileSharePlugin"
    public let jsName = "FileShare"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise)
    ]

    @objc func share(_ call: CAPPluginCall) {
        guard let filename = call.getString("filename"),
              !filename.isEmpty, filename != ".", filename != "..",
              (filename as NSString).lastPathComponent == filename,
              let encoded = call.getString("data"),
              let data = Data(base64Encoded: encoded), !data.isEmpty else {
            call.reject("Invalid file to share.")
            return
        }
        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController, presenter.presentedViewController == nil else {
                call.reject("Could not open the share sheet. Please try again.")
                return
            }
            let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            let file = directory.appendingPathComponent(filename)
            do {
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                try data.write(to: file, options: .atomic)
            } catch {
                self.removeTemporaryDirectory(directory)
                call.reject("Could not prepare the file for sharing: \(error.localizedDescription)")
                return
            }
            let activity = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            if let popover = activity.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
                popover.permittedArrowDirections = []
            }
            activity.completionWithItemsHandler = { _, _, _, error in
                self.removeTemporaryDirectory(directory)
                if let error = error {
                    call.reject("Could not share the file: \(error.localizedDescription)")
                } else {
                    call.resolve()
                }
            }
            presenter.present(activity, animated: true)
        }
    }

    private func removeTemporaryDirectory(_ directory: URL) {
        do {
            if FileManager.default.fileExists(atPath: directory.path) {
                try FileManager.default.removeItem(at: directory)
            }
        } catch {
            NSLog("Could not remove temporary shared file: %@", error.localizedDescription)
        }
    }
}
