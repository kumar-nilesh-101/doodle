import com.sun.jdi.*;
import com.sun.jdi.connect.*;
import com.sun.jdi.event.*;
import com.sun.jdi.request.*;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

/**
 * A small Debug Adapter Protocol server for Java, built on JDI (the JDK's own debugger API).
 *
 * It does what Doodle's debugger panel needs and no more: launch one JVM (the JUnit console
 * launcher running one test method), line breakpoints, continue / step over / into / out / pause,
 * threads, call stack, and variables (locals, fields, arrays, and the contents of collections and
 * maps). Classes are in the default package and their sources sit flat in `sourceRoot`.
 *
 * Usage: java --add-modules jdk.jdi -cp <dir> DapServer   (prints the port it listens on)
 */
public class DapServer {
    public static void main(String[] args) throws Exception {
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            System.out.println("DAP server listening at 127.0.0.1:" + server.getLocalPort());
            System.out.flush();
            Socket socket = server.accept();
            new DapServer(socket).serve();
        }
        System.exit(0);
    }

    private static final String[] EXCLUDED = {"java.*", "javax.*", "jdk.*", "sun.*", "com.sun.*", "org.junit.*", "org.opentest4j.*", "org.apiguardian.*"};
    private static final int MAX_CHILDREN = 200;

    private final Socket socket;
    private final InputStream in;
    private final OutputStream out;
    private int seq = 1;

    private VirtualMachine vm;
    private Process process;
    private Path sourceRoot = Paths.get(".").toAbsolutePath();
    private boolean configured;
    private volatile boolean terminated;

    /** Source path → requested lines. */
    private final Map<String, List<Integer>> wanted = new LinkedHashMap<>();
    /** Source path → breakpoint ids, in line order (DAP ids for the requested lines). */
    private final Map<String, List<Integer>> wantedIds = new HashMap<>();
    private final Map<String, List<BreakpointRequest>> active = new HashMap<>();
    private final Map<String, ClassPrepareRequest> prepares = new HashMap<>();
    private final Map<BreakpointRequest, Integer> bpIds = new HashMap<>();
    private int nextBpId = 1;

    /** Handles for frames and variable containers; valid until the program runs again. */
    private final Map<Integer, Object[]> frames = new HashMap<>();
    private final Map<Integer, Object> containers = new HashMap<>();
    private int nextHandle = 1;
    private ThreadReference stoppedThread;

    DapServer(Socket socket) throws IOException {
        this.socket = socket;
        this.in = new BufferedInputStream(socket.getInputStream());
        this.out = socket.getOutputStream();
    }

    // ------------------------------------------------------------------------------------------
    // Transport

    void serve() throws IOException {
        while (!terminated) {
            Map<String, Object> msg = readMessage();
            if (msg == null) break;
            if (!"request".equals(msg.get("type"))) continue;
            String command = (String) msg.get("command");
            @SuppressWarnings("unchecked")
            Map<String, Object> a = (Map<String, Object>) msg.getOrDefault("arguments", new HashMap<>());
            try {
                Object body = handle(command, a == null ? new HashMap<>() : a, msg);
                if (body != NO_RESPONSE) respond(msg, true, body, null);
            } catch (Exception e) {
                respond(msg, false, null, e.getMessage() == null ? e.toString() : e.getMessage());
            }
        }
        shutdown();
    }

    private static final Object NO_RESPONSE = new Object();

    private Map<String, Object> readMessage() throws IOException {
        int length = -1;
        StringBuilder line = new StringBuilder();
        while (true) {
            int c = in.read();
            if (c < 0) return null;
            if (c == '\n') {
                String l = line.toString().trim();
                line.setLength(0);
                if (l.isEmpty()) {
                    if (length >= 0) break;
                    continue;
                }
                int colon = l.indexOf(':');
                if (colon > 0 && l.substring(0, colon).trim().equalsIgnoreCase("Content-Length")) length = Integer.parseInt(l.substring(colon + 1).trim());
            } else line.append((char) c);
        }
        byte[] buf = in.readNBytes(length);
        if (buf.length < length) return null;
        @SuppressWarnings("unchecked")
        Map<String, Object> m = (Map<String, Object>) Json.parse(new String(buf, StandardCharsets.UTF_8));
        return m;
    }

    private synchronized void send(Map<String, Object> m) {
        m.put("seq", seq++);
        byte[] body = Json.write(m).getBytes(StandardCharsets.UTF_8);
        try {
            out.write(("Content-Length: " + body.length + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            out.write(body);
            out.flush();
        } catch (IOException e) {
            terminated = true;
        }
    }

    private void respond(Map<String, Object> req, boolean ok, Object body, String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", "response");
        m.put("request_seq", req.get("seq"));
        m.put("command", req.get("command"));
        m.put("success", ok);
        if (body != null) m.put("body", body);
        if (message != null) m.put("message", message);
        send(m);
    }

    private void event(String name, Map<String, Object> body) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", "event");
        m.put("event", name);
        m.put("body", body == null ? new LinkedHashMap<>() : body);
        send(m);
    }

    private static Map<String, Object> obj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) if (kv[i + 1] != null) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    // ------------------------------------------------------------------------------------------
    // Requests

    private Object handle(String command, Map<String, Object> a, Map<String, Object> req) throws Exception {
        switch (command) {
            case "initialize":
                return obj("supportsConfigurationDoneRequest", true, "supportsTerminateRequest", true, "supportsDelayedStackTraceLoading", false,
                        "exceptionBreakpointFilters", List.of());
            case "launch":
                launch(a);
                respond(req, true, obj(), null);
                event("initialized", null);
                return NO_RESPONSE;
            case "setBreakpoints":
                return setBreakpoints(a);
            case "setExceptionBreakpoints":
                return obj("breakpoints", List.of());
            case "configurationDone":
                synchronized (this) {
                    configured = true;
                    if (vm != null) vm.resume();
                }
                return obj();
            case "threads":
                return threads();
            case "stackTrace":
                return stackTrace(a);
            case "scopes":
                return scopes(a);
            case "variables":
                return variables(a);
            case "continue":
                resume();
                return obj("allThreadsContinued", true);
            case "next":
                step(a, StepRequest.STEP_OVER);
                return obj();
            case "stepIn":
                step(a, StepRequest.STEP_INTO);
                return obj();
            case "stepOut":
                step(a, StepRequest.STEP_OUT);
                return obj();
            case "pause":
                synchronized (this) {
                    if (vm == null) return obj();
                    vm.suspend();
                    ThreadReference t = mainThread();
                    stoppedThread = t;
                    event("stopped", obj("reason", "pause", "threadId", t == null ? 1 : (int) t.uniqueID(), "allThreadsStopped", true));
                }
                return obj();
            case "disconnect":
            case "terminate":
                respond(req, true, obj(), null);
                terminated = true;
                return NO_RESPONSE;
            default:
                throw new UnsupportedOperationException(command + " is not supported");
        }
    }

    private void launch(Map<String, Object> a) throws Exception {
        LaunchingConnector connector = Bootstrap.virtualMachineManager().defaultConnector();
        Map<String, Connector.Argument> args = connector.defaultArguments();
        String main = (String) a.get("mainClass");
        @SuppressWarnings("unchecked")
        List<Object> progArgs = (List<Object>) a.getOrDefault("args", List.of());
        @SuppressWarnings("unchecked")
        List<Object> vmArgs = (List<Object>) a.getOrDefault("vmArgs", List.of());
        StringBuilder mainLine = new StringBuilder(main);
        for (Object o : progArgs) mainLine.append(' ').append(quote(String.valueOf(o)));
        StringBuilder options = new StringBuilder("-cp " + quote(String.valueOf(a.get("classpath"))));
        for (Object o : vmArgs) options.append(' ').append(quote(String.valueOf(o)));
        args.get("main").setValue(mainLine.toString());
        args.get("options").setValue(options.toString());
        args.get("suspend").setValue("true");
        String home = (String) a.getOrDefault("javaHome", System.getProperty("java.home"));
        if (home != null) args.get("home").setValue(home);
        if (a.get("sourceRoot") != null) sourceRoot = Paths.get((String) a.get("sourceRoot")).toRealPath();

        synchronized (this) {
            vm = connector.launch(args);
            process = vm.process();
            for (String path : wanted.keySet()) applyBreakpoints(path);
        }
        pump(process.getInputStream(), "stdout");
        pump(process.getErrorStream(), "stderr");
        Thread events = new Thread(this::eventLoop, "jdi-events");
        events.setDaemon(true);
        events.start();
    }

    private static String quote(String s) {
        return s.contains(" ") ? '"' + s + '"' : s;
    }

    private final List<Thread> pumps = new ArrayList<>();

    private void pump(InputStream stream, String category) {
        Thread t = new Thread(() -> {
            byte[] buf = new byte[8192];
            try {
                int n;
                while ((n = stream.read(buf)) > 0) event("output", obj("category", category, "output", new String(buf, 0, n, StandardCharsets.UTF_8)));
            } catch (IOException ignored) {
            }
        }, "pump-" + category);
        t.setDaemon(true);
        t.start();
        pumps.add(t);
    }

    // --- breakpoints ---

    private synchronized Object setBreakpoints(Map<String, Object> a) {
        @SuppressWarnings("unchecked")
        Map<String, Object> source = (Map<String, Object>) a.get("source");
        String path = normalize((String) source.get("path"));
        List<Integer> lines = new ArrayList<>();
        @SuppressWarnings("unchecked")
        List<Object> bps = (List<Object>) a.get("breakpoints");
        if (bps != null) for (Object o : bps) lines.add(((Number) ((Map<?, ?>) o).get("line")).intValue());
        wanted.put(path, lines);
        List<Integer> ids = new ArrayList<>();
        for (int i = 0; i < lines.size(); i++) ids.add(nextBpId++);
        wantedIds.put(path, ids);
        Map<Integer, Integer> verified = vm == null ? Map.of() : applyBreakpoints(path);
        List<Object> result = new ArrayList<>();
        for (int i = 0; i < lines.size(); i++) {
            Integer actual = verified.get(lines.get(i));
            result.add(obj("id", ids.get(i), "verified", actual != null, "line", actual != null ? actual : lines.get(i)));
        }
        return obj("breakpoints", result);
    }

    private String normalize(String path) {
        Path p = Paths.get(path);
        if (!p.isAbsolute()) p = sourceRoot.resolve(p);
        try {
            return p.toRealPath().toString();
        } catch (IOException e) {
            return p.normalize().toString();
        }
    }

    /** (Re)creates the breakpoint requests of one source file. Returns requested line → actual line. */
    private Map<Integer, Integer> applyBreakpoints(String path) {
        EventRequestManager erm = vm.eventRequestManager();
        for (BreakpointRequest r : active.getOrDefault(path, List.of())) {
            erm.deleteEventRequest(r);
            bpIds.remove(r);
        }
        active.remove(path);
        String sourceName = Paths.get(path).getFileName().toString();
        if (!prepares.containsKey(path)) {
            ClassPrepareRequest cpr = erm.createClassPrepareRequest();
            cpr.addSourceNameFilter(sourceName);
            cpr.setSuspendPolicy(EventRequest.SUSPEND_ALL);
            cpr.enable();
            prepares.put(path, cpr);
        }
        Map<Integer, Integer> verified = new HashMap<>();
        for (ReferenceType type : vm.allClasses()) {
            if (sourceName.equals(sourceNameOf(type))) verified.putAll(breakpointsIn(type, path));
        }
        return verified;
    }

    private Map<Integer, Integer> breakpointsIn(ReferenceType type, String path) {
        Map<Integer, Integer> verified = new HashMap<>();
        List<Integer> lines = wanted.getOrDefault(path, List.of());
        List<Integer> ids = wantedIds.getOrDefault(path, List.of());
        EventRequestManager erm = vm.eventRequestManager();
        for (int i = 0; i < lines.size(); i++) {
            int line = lines.get(i);
            try {
                List<Location> locs = type.locationsOfLine(line);
                if (locs.isEmpty()) continue;
                BreakpointRequest r = erm.createBreakpointRequest(locs.get(0));
                r.setSuspendPolicy(EventRequest.SUSPEND_ALL);
                r.enable();
                active.computeIfAbsent(path, k -> new ArrayList<>()).add(r);
                bpIds.put(r, ids.get(i));
                verified.put(line, line);
            } catch (AbsentInformationException ignored) {
            }
        }
        return verified;
    }

    private static String sourceNameOf(ReferenceType type) {
        try {
            return type.sourceName();
        } catch (AbsentInformationException e) {
            return null;
        }
    }

    // --- running ---

    private synchronized void resume() {
        clearHandles();
        if (vm != null) vm.resume();
    }

    private synchronized void step(Map<String, Object> a, int depth) {
        ThreadReference t = thread(a);
        EventRequestManager erm = vm.eventRequestManager();
        for (StepRequest s : new ArrayList<>(erm.stepRequests())) if (s.thread().equals(t)) erm.deleteEventRequest(s);
        StepRequest s = erm.createStepRequest(t, StepRequest.STEP_LINE, depth);
        for (String ex : EXCLUDED) s.addClassExclusionFilter(ex);
        s.addCountFilter(1);
        s.setSuspendPolicy(EventRequest.SUSPEND_ALL);
        s.enable();
        clearHandles();
        vm.resume();
    }

    private void eventLoop() {
        EventQueue queue = vm.eventQueue();
        while (true) {
            EventSet set;
            try {
                set = queue.remove();
            } catch (InterruptedException | VMDisconnectedException e) {
                break;
            }
            boolean resume = true;
            boolean dead = false;
            for (Event e : set) {
                if (e instanceof VMStartEvent) {
                    synchronized (this) {
                        // Stays suspended until configurationDone (the breakpoints are in by then).
                        if (!configured) resume = false;
                    }
                } else if (e instanceof ClassPrepareEvent cpe) {
                    synchronized (this) {
                        ReferenceType type = cpe.referenceType();
                        String sn = sourceNameOf(type);
                        for (String path : wanted.keySet()) {
                            if (!Paths.get(path).getFileName().toString().equals(sn)) continue;
                            Map<Integer, Integer> ok = breakpointsIn(type, path);
                            List<Integer> lines = wanted.get(path);
                            List<Integer> ids = wantedIds.get(path);
                            for (int i = 0; i < lines.size(); i++) {
                                if (ok.containsKey(lines.get(i))) event("breakpoint", obj("reason", "changed", "breakpoint", obj("id", ids.get(i), "verified", true, "line", lines.get(i))));
                            }
                        }
                    }
                } else if (e instanceof BreakpointEvent be) {
                    resume = false;
                    synchronized (this) {
                        stoppedThread = be.thread();
                        Integer id = bpIds.get((BreakpointRequest) be.request());
                        event("stopped", obj("reason", "breakpoint", "threadId", (int) be.thread().uniqueID(), "allThreadsStopped", true,
                                "hitBreakpointIds", id == null ? null : List.of(id)));
                    }
                } else if (e instanceof StepEvent se) {
                    resume = false;
                    synchronized (this) {
                        vm.eventRequestManager().deleteEventRequest(se.request());
                        stoppedThread = se.thread();
                        event("stopped", obj("reason", "step", "threadId", (int) se.thread().uniqueID(), "allThreadsStopped", true));
                    }
                } else if (e instanceof VMDeathEvent || e instanceof VMDisconnectEvent) {
                    dead = true;
                }
            }
            if (dead) break;
            if (resume) set.resume();
        }
        for (Thread p : pumps) {
            try {
                p.join(2000);
            } catch (InterruptedException ignored) {
            }
        }
        int code = 0;
        try {
            code = process.waitFor();
        } catch (InterruptedException ignored) {
        }
        event("exited", obj("exitCode", code));
        event("terminated", null);
        terminated = true;
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }

    private void shutdown() {
        try {
            if (vm != null) vm.exit(1);
        } catch (Exception ignored) {
        }
        if (process != null) process.destroyForcibly();
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }

    // --- inspection ---

    private ThreadReference thread(Map<String, Object> a) {
        Object id = a.get("threadId");
        if (id != null) for (ThreadReference t : vm.allThreads()) if ((int) t.uniqueID() == ((Number) id).intValue()) return t;
        if (stoppedThread != null) return stoppedThread;
        throw new IllegalStateException("No such thread");
    }

    private ThreadReference mainThread() {
        for (ThreadReference t : vm.allThreads()) if ("main".equals(t.name())) return t;
        return vm.allThreads().isEmpty() ? null : vm.allThreads().get(0);
    }

    private synchronized Object threads() {
        List<Object> list = new ArrayList<>();
        if (vm != null) {
            for (ThreadReference t : vm.allThreads()) {
                ThreadGroupReference g = t.threadGroup();
                if (g != null && "system".equals(g.name())) continue;
                list.add(obj("id", (int) t.uniqueID(), "name", t.name()));
            }
        }
        return obj("threads", list);
    }

    private synchronized Object stackTrace(Map<String, Object> a) throws IncompatibleThreadStateException {
        ThreadReference t = thread(a);
        int start = a.get("startFrame") == null ? 0 : ((Number) a.get("startFrame")).intValue();
        int levels = a.get("levels") == null ? 0 : ((Number) a.get("levels")).intValue();
        List<StackFrame> all = t.frames();
        int end = levels > 0 ? Math.min(all.size(), start + levels) : all.size();
        List<Object> list = new ArrayList<>();
        for (int i = start; i < end; i++) {
            Location loc = all.get(i).location();
            int handle = nextHandle++;
            frames.put(handle, new Object[]{t, i});
            String typeName = loc.declaringType().name();
            String simple = typeName.substring(typeName.lastIndexOf('.') + 1);
            Map<String, Object> frame = obj("id", handle, "name", simple + "." + loc.method().name(), "line", Math.max(0, loc.lineNumber()), "column", 1);
            String sn = sourceNameOf(loc.declaringType());
            Path file = sn == null || typeName.contains(".") ? null : sourceRoot.resolve(sn);
            if (file != null && Files.exists(file)) frame.put("source", obj("name", sn, "path", file.toString()));
            else {
                if (sn != null) frame.put("source", obj("name", sn, "presentationHint", "deemphasize"));
                frame.put("presentationHint", "subtle");
            }
            list.add(frame);
        }
        return obj("stackFrames", list, "totalFrames", all.size());
    }

    private synchronized Object scopes(Map<String, Object> a) {
        int id = ((Number) a.get("frameId")).intValue();
        Object[] f = frames.get(id);
        if (f == null) throw new IllegalStateException("That frame is gone (the program ran on)");
        int handle = nextHandle++;
        containers.put(handle, f);
        return obj("scopes", List.of(obj("name", "Locals", "variablesReference", handle, "expensive", false, "presentationHint", "locals")));
    }

    private synchronized Object variables(Map<String, Object> a) throws Exception {
        int ref = ((Number) a.get("variablesReference")).intValue();
        Object c = containers.get(ref);
        List<Object> list = new ArrayList<>();
        if (c instanceof Object[] f) {
            ThreadReference t = (ThreadReference) f[0];
            StackFrame frame = t.frame((Integer) f[1]);
            ObjectReference self = frame.thisObject();
            if (self != null) list.add(variable("this", self, t));
            try {
                List<LocalVariable> locals = frame.visibleVariables();
                Map<LocalVariable, Value> values = frame.getValues(locals);
                for (LocalVariable v : locals) list.add(variable(v.name(), values.get(v), t));
            } catch (AbsentInformationException e) {
                list.add(obj("name", "(no local variable info)", "value", "compiled without -g", "variablesReference", 0));
            }
        } else if (c instanceof ArrayReference arr) {
            int n = Math.min(arr.length(), MAX_CHILDREN);
            List<Value> values = n == 0 ? List.of() : arr.getValues(0, n);
            for (int i = 0; i < n; i++) list.add(variable("[" + i + "]", values.get(i), stoppedThread));
            if (arr.length() > n) list.add(obj("name", "…", "value", (arr.length() - n) + " more", "variablesReference", 0));
        } else if (c instanceof Entries entries) {
            for (int i = 0; i < entries.entries.size(); i++) {
                ObjectReference entry = (ObjectReference) entries.entries.get(i);
                Value k = invoke(entry, "getKey", entries.thread);
                Value v = invoke(entry, "getValue", entries.thread);
                list.add(variable(preview(k, entries.thread), v, entries.thread));
            }
        } else if (c instanceof Children ch) {
            ObjectReference o = ch.object;
            ArrayReference contents = collectionContents(o, ch.thread);
            if (contents != null) {
                int n = Math.min(contents.length(), MAX_CHILDREN);
                if (isMap(o.referenceType())) {
                    containers.put(ref, new Entries(contents.length() == 0 ? List.of() : contents.getValues(0, n), ch.thread));
                    return variables(a);
                }
                List<Value> values = n == 0 ? List.of() : contents.getValues(0, n);
                for (int i = 0; i < n; i++) list.add(variable("[" + i + "]", values.get(i), ch.thread));
            } else {
                for (Field fd : o.referenceType().allFields()) {
                    if (fd.isStatic() || fd.isSynthetic()) continue;
                    list.add(variable(fd.name(), o.getValue(fd), ch.thread));
                }
            }
        }
        return obj("variables", list);
    }

    private record Children(ObjectReference object, ThreadReference thread) {}

    private record Entries(List<Value> entries, ThreadReference thread) {}

    private Map<String, Object> variable(String name, Value v, ThreadReference t) {
        int ref = 0;
        if (v instanceof ArrayReference arr && arr.length() > 0) {
            ref = nextHandle++;
            containers.put(ref, arr);
        } else if (v instanceof ObjectReference o && !(v instanceof StringReference) && !isBoxed(o.referenceType()) && !(o.referenceType() instanceof ClassType ct && ct.isEnum())) {
            ref = nextHandle++;
            containers.put(ref, new Children(o, t));
        }
        return obj("name", name, "value", preview(v, t), "type", v == null ? null : simpleType(v.type().name()), "variablesReference", ref);
    }

    private static String simpleType(String name) {
        return name.replaceAll("\\b[a-z][\\w]*\\.", "");
    }

    private String preview(Value v, ThreadReference t) {
        if (v == null) return "null";
        if (v instanceof StringReference s) return Json.quote(clip(s.value(), 200));
        if (v instanceof CharValue c) return "'" + c.value() + "'";
        if (v instanceof PrimitiveValue) return v.toString();
        if (v instanceof ArrayReference arr) {
            String type = simpleType(arr.type().name());
            return type.replaceFirst("\\[\\]", "[" + arr.length() + "]");
        }
        ObjectReference o = (ObjectReference) v;
        ReferenceType type = o.referenceType();
        String simple = simpleType(type.name());
        if (isBoxed(type)) {
            Field f = type.fieldByName("value");
            return f == null ? simple : String.valueOf(o.getValue(f));
        }
        if (type instanceof ClassType ct && ct.isEnum()) {
            Field f = ((ClassType) type).fieldByName("name");
            Value n = f == null ? null : o.getValue(f);
            return n instanceof StringReference s ? s.value() : simple;
        }
        if (t != null && (isCollection(type) || isMap(type))) {
            Value size = invoke(o, "size", t);
            return simple + " (size " + (size == null ? "?" : size) + ")";
        }
        if (t != null && overridesToString(type)) {
            Value s = invoke(o, "toString", t);
            if (s instanceof StringReference str) return clip(str.value(), 200);
        }
        return simple;
    }

    private static String clip(String s, int max) {
        return s.length() > max ? s.substring(0, max) + "…" : s;
    }

    private static final Set<String> BOXED = Set.of("java.lang.Integer", "java.lang.Long", "java.lang.Short", "java.lang.Byte", "java.lang.Double",
            "java.lang.Float", "java.lang.Boolean", "java.lang.Character");

    private static boolean isBoxed(ReferenceType t) {
        return BOXED.contains(t.name());
    }

    private static boolean implementsInterface(ReferenceType t, String iface) {
        if (t instanceof ClassType ct) {
            for (InterfaceType i : ct.allInterfaces()) if (i.name().equals(iface)) return true;
        }
        return false;
    }

    private static boolean isCollection(ReferenceType t) {
        return implementsInterface(t, "java.util.Collection");
    }

    private static boolean isMap(ReferenceType t) {
        return implementsInterface(t, "java.util.Map");
    }

    private static boolean overridesToString(ReferenceType t) {
        if (!(t instanceof ClassType ct)) return false;
        Method m = ct.concreteMethodByName("toString", "()Ljava/lang/String;");
        return m != null && !m.declaringType().name().equals("java.lang.Object") && !m.declaringType().name().startsWith("java.");
    }

    /** A collection's elements (toArray()) or a map's entries (entrySet().toArray()). */
    private ArrayReference collectionContents(ObjectReference o, ThreadReference t) {
        if (t == null) return null;
        if (isCollection(o.referenceType())) return invoke(o, "toArray", t) instanceof ArrayReference a ? a : null;
        if (isMap(o.referenceType())) {
            Value set = invoke(o, "entrySet", t);
            return set instanceof ObjectReference s && invoke(s, "toArray", t) instanceof ArrayReference a ? a : null;
        }
        return null;
    }

    /** Calls a no-argument method in the stopped thread (other threads stay suspended). */
    private Value invoke(ObjectReference o, String name, ThreadReference t) {
        if (t == null || o == null) return null;
        try {
            List<Method> ms = o.referenceType().methodsByName(name);
            for (Method m : ms) {
                if (!m.argumentTypeNames().isEmpty() || m.isAbstract() || m.isStatic()) continue;
                return o.invokeMethod(t, m, List.of(), ObjectReference.INVOKE_SINGLE_THREADED);
            }
            if (o.referenceType() instanceof ClassType ct) {
                Method m = ct.concreteMethodByName(name, name.equals("toString") ? "()Ljava/lang/String;" : name.equals("size") ? "()I" : name.equals("toArray") ? "()[Ljava/lang/Object;" : name.equals("entrySet") ? "()Ljava/util/Set;" : "()Ljava/lang/Object;");
                if (m != null) return o.invokeMethod(t, m, List.of(), ObjectReference.INVOKE_SINGLE_THREADED);
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private void clearHandles() {
        frames.clear();
        containers.clear();
        stoppedThread = null;
    }

    // ------------------------------------------------------------------------------------------
    // Minimal JSON

    static final class Json {
        private final String s;
        private int i;

        private Json(String s) {
            this.s = s;
        }

        static Object parse(String s) {
            Json j = new Json(s);
            Object v = j.value();
            return v;
        }

        private void ws() {
            while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++;
        }

        private Object value() {
            ws();
            char c = s.charAt(i);
            if (c == '{') {
                i++;
                Map<String, Object> m = new LinkedHashMap<>();
                ws();
                if (s.charAt(i) == '}') {
                    i++;
                    return m;
                }
                while (true) {
                    ws();
                    String k = string();
                    ws();
                    i++; // :
                    m.put(k, value());
                    ws();
                    if (s.charAt(i++) == '}') return m;
                }
            }
            if (c == '[') {
                i++;
                List<Object> l = new ArrayList<>();
                ws();
                if (s.charAt(i) == ']') {
                    i++;
                    return l;
                }
                while (true) {
                    l.add(value());
                    ws();
                    if (s.charAt(i++) == ']') return l;
                }
            }
            if (c == '"') return string();
            if (s.startsWith("true", i)) {
                i += 4;
                return true;
            }
            if (s.startsWith("false", i)) {
                i += 5;
                return false;
            }
            if (s.startsWith("null", i)) {
                i += 4;
                return null;
            }
            int start = i;
            while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
            String n = s.substring(start, i);
            if (n.contains(".") || n.contains("e") || n.contains("E")) return Double.parseDouble(n);
            return Long.parseLong(n);
        }

        private String string() {
            StringBuilder b = new StringBuilder();
            i++; // opening quote
            while (true) {
                char c = s.charAt(i++);
                if (c == '"') return b.toString();
                if (c != '\\') {
                    b.append(c);
                    continue;
                }
                char e = s.charAt(i++);
                switch (e) {
                    case 'n' -> b.append('\n');
                    case 't' -> b.append('\t');
                    case 'r' -> b.append('\r');
                    case 'b' -> b.append('\b');
                    case 'f' -> b.append('\f');
                    case 'u' -> {
                        b.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
                        i += 4;
                    }
                    default -> b.append(e);
                }
            }
        }

        static String write(Object v) {
            StringBuilder b = new StringBuilder();
            write(b, v);
            return b.toString();
        }

        private static void write(StringBuilder b, Object v) {
            if (v == null) b.append("null");
            else if (v instanceof String s) b.append(quote(s));
            else if (v instanceof Number || v instanceof Boolean) b.append(v);
            else if (v instanceof Map<?, ?> m) {
                b.append('{');
                boolean first = true;
                for (Map.Entry<?, ?> e : m.entrySet()) {
                    if (!first) b.append(',');
                    first = false;
                    b.append(quote(String.valueOf(e.getKey()))).append(':');
                    write(b, e.getValue());
                }
                b.append('}');
            } else if (v instanceof Collection<?> c) {
                b.append('[');
                boolean first = true;
                for (Object o : c) {
                    if (!first) b.append(',');
                    first = false;
                    write(b, o);
                }
                b.append(']');
            } else b.append(quote(v.toString()));
        }

        static String quote(String s) {
            StringBuilder b = new StringBuilder("\"");
            for (char c : s.toCharArray()) {
                switch (c) {
                    case '"' -> b.append("\\\"");
                    case '\\' -> b.append("\\\\");
                    case '\n' -> b.append("\\n");
                    case '\r' -> b.append("\\r");
                    case '\t' -> b.append("\\t");
                    default -> {
                        if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                        else b.append(c);
                    }
                }
            }
            return b.append('"').toString();
        }
    }
}
