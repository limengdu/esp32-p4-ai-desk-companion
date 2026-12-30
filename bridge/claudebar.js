ObjC.import("JavaScriptCore");

function run(argv) {
    const source = $.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null);
    const input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
    const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input, $.NSUTF8StringEncoding));
    const context = $.JSContext.alloc.init;
    context.evaluateScript(source);
    const result = context.objectForKeyedSubscript("read").callWithArguments([{ text }]);
    const usage = ObjC.deepUnwrap(result.toObject);
    return JSON.stringify(usage.quotas || []);
}
