package com.example.kursach.controller;

import com.auth0.jwt.interfaces.DecodedJWT;
import com.example.kursach.entity.DocRoute;
import com.example.kursach.entity.Document;
import com.example.kursach.entity.User;
import com.example.kursach.repository.DocRouteRepository;
import com.example.kursach.repository.DocumentRepository;
import com.example.kursach.util.JwtUtil;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/analytics")
@CrossOrigin(origins = "*")
public class AnalyticsController {

    @Autowired
    private DocumentRepository documentRepository;

    @Autowired
    private DocRouteRepository docRouteRepository;

    private DecodedJWT parseToken(String auth) {
        if (auth == null || !auth.startsWith("Bearer ")) return null;
        try {
            String token = auth.substring(7);
            return JwtUtil.verifyToken(token);
        } catch (Exception e) {
            return null;
        }
    }

    private Long getCurrentUserId(String auth) {
        DecodedJWT jwt = parseToken(auth);
        if (jwt == null) return null;
        try {
            return Long.parseLong(jwt.getSubject());
        } catch (Exception e) {
            return null;
        }
    }

    private String getCurrentRole(String auth) {
        DecodedJWT jwt = parseToken(auth);
        if (jwt == null) return null;
        try {
            String r = jwt.getClaim("roleCode").asString();
            return r == null ? "EMPLOYEE" : r.toUpperCase();
        } catch (Exception e) {
            return "EMPLOYEE";
        }
    }

    private boolean isAuthorized(String auth) {
        return parseToken(auth) != null;
    }

    private String shortName(User u) {
        if (u == null) return "—";
        String ln = u.getLastName() == null ? "" : u.getLastName();
        String fn = u.getFirstName() == null ? "" : u.getFirstName();
        String mn = u.getMiddleName() == null ? "" : u.getMiddleName();
        StringBuilder sb = new StringBuilder(ln);
        if (!fn.isEmpty()) sb.append(' ').append(fn.charAt(0)).append('.');
        if (!mn.isEmpty()) sb.append(' ').append(mn.charAt(0)).append('.');
        return sb.toString().trim();
    }

    @GetMapping("/discipline")
    public ResponseEntity<?> getDiscipline(
            @RequestHeader(value = "Authorization", required = false) String auth) {
        Long currentUserId = getCurrentUserId(auth);
        String role = getCurrentRole(auth);
        if (currentUserId == null || role == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        }

        boolean isAdmin = "ADMIN".equals(role);
        boolean isManager = "MANAGER".equals(role) || "HEAD".equals(role);

        List<Document> allDocs = documentRepository.findAll();
        List<DocRoute> allRoutes = docRouteRepository.findAll();

        List<Document> visibleDocs;
        if (isAdmin) {
            visibleDocs = allDocs;
        } else if (isManager) {
            User me = allDocs.stream()
                    .map(Document::getAuthor)
                    .filter(u -> u != null && currentUserId.equals(u.getUserId()))
                    .findFirst().orElse(null);
            Long deptId = (me != null && me.getDepartment() != null)
                    ? me.getDepartment().getDepartmentId() : null;
            if (deptId == null) {
                visibleDocs = Collections.emptyList();
            } else {
                Long finalDeptId = deptId;
                visibleDocs = allDocs.stream()
                        .filter(d -> d.getAuthor() != null
                                && d.getAuthor().getDepartment() != null
                                && finalDeptId.equals(d.getAuthor().getDepartment().getDepartmentId()))
                        .collect(Collectors.toList());
            }
        } else {
            visibleDocs = allDocs.stream()
                    .filter(d -> d.getAuthor() != null && currentUserId.equals(d.getAuthor().getUserId()))
                    .collect(Collectors.toList());
        }

        Map<Long, List<DocRoute>> routesByDoc = allRoutes.stream()
                .filter(r -> r.getDocument() != null && r.getDocument().getDocumentId() != null)
                .collect(Collectors.groupingBy(r -> r.getDocument().getDocumentId()));

        LocalDateTime now = LocalDateTime.now();

        long totalActive = visibleDocs.stream()
                .filter(d -> !"COMPLETED".equals(d.getStatus()) && !"ARCHIVED".equals(d.getStatus()))
                .count();

        long completedOnTime = 0;
        long overdue = 0;

        for (Document d : visibleDocs) {
            List<DocRoute> dr = routesByDoc.getOrDefault(d.getDocumentId(), Collections.emptyList());
            if ("COMPLETED".equals(d.getStatus())) {
                boolean late = dr.stream().anyMatch(r ->
                        r.getDeadline() != null && r.getCompletedAt() != null
                                && r.getCompletedAt().isAfter(r.getDeadline()));
                if (!late) completedOnTime++;
            } else if (!"ARCHIVED".equals(d.getStatus())) {
                boolean od = dr.stream().anyMatch(r ->
                        r.getDeadline() != null && r.getDeadline().isBefore(now)
                                && ("PENDING".equals(r.getStatus()) || "IN_PROGRESS".equals(r.getStatus())));
                if (od) overdue++;
            }
        }

        long completed = visibleDocs.stream()
                .filter(d -> "COMPLETED".equals(d.getStatus()))
                .count();

        double onTimePercent = completed > 0
                ? Math.round(completedOnTime * 1000.0 / completed) / 10.0 : 0;
        double overduePercent = totalActive > 0
                ? Math.round(overdue * 1000.0 / totalActive) / 10.0 : 0;

        YearMonth start = YearMonth.from(now).minusMonths(5);
        DateTimeFormatter fmt = DateTimeFormatter.ofPattern("MM.yyyy");
        List<Map<String, Object>> monthlyStats = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            YearMonth ym = start.plusMonths(i);
            long rec = visibleDocs.stream()
                    .filter(d -> d.getCreatedAt() != null && YearMonth.from(d.getCreatedAt()).equals(ym))
                    .count();
            long comp = visibleDocs.stream()
                    .filter(d -> d.getCompletedAt() != null && YearMonth.from(d.getCompletedAt()).equals(ym))
                    .count();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("month", ym.atDay(1).format(fmt));
            m.put("received", rec);
            m.put("completed", comp);
            monthlyStats.add(m);
        }

        List<Map<String, Object>> employeeStats = new ArrayList<>();
        if (isAdmin || isManager) {
            Map<Long, long[]> agg = new LinkedHashMap<>();
            Map<Long, User> users = new LinkedHashMap<>();
            for (Document d : visibleDocs) {
                if (d.getAuthor() == null) continue;
                Long uid = d.getAuthor().getUserId();
                users.put(uid, d.getAuthor());
                long[] arr = agg.computeIfAbsent(uid, k -> new long[3]);
                if ("COMPLETED".equals(d.getStatus())) {
                    List<DocRoute> dr = routesByDoc.getOrDefault(d.getDocumentId(), Collections.emptyList());
                    boolean late = dr.stream().anyMatch(r ->
                            r.getDeadline() != null && r.getCompletedAt() != null
                                    && r.getCompletedAt().isAfter(r.getDeadline()));
                    arr[0]++;
                    if (late) arr[2]++; else arr[1]++;
                }
            }
            for (Map.Entry<Long, long[]> e : agg.entrySet()) {
                User u = users.get(e.getKey());
                long total = e.getValue()[0];
                long onTime = e.getValue()[1];
                long over = e.getValue()[2];
                long eff = total > 0 ? Math.round(onTime * 100.0 / total) : 0;
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("name", shortName(u));
                m.put("total", total);
                m.put("onTime", onTime);
                m.put("overdue", over);
                m.put("efficiency", eff);
                employeeStats.add(m);
            }
            employeeStats.sort((a, b) -> Long.compare((Long) b.get("total"), (Long) a.get("total")));
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("isAdmin", isAdmin);
        result.put("isManager", isManager);
        result.put("totalActive", totalActive);
        result.put("completedOnTime", completedOnTime);
        result.put("onTimePercent", onTimePercent);
        result.put("overdue", overdue);
        result.put("overduePercent", overduePercent);
        result.put("monthlyStats", monthlyStats);
        result.put("employeeStats", employeeStats);
        return ResponseEntity.ok(result);
    }

    @GetMapping("/bottlenecks")
    public ResponseEntity<?> getBottlenecks(
            @RequestHeader(value = "Authorization", required = false) String auth) {
        if (!isAuthorized(auth)) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));

        List<DocRoute> routes = docRouteRepository.findAll();
        Map<String, List<Double>> stageHours = new LinkedHashMap<>();

        for (DocRoute r : routes) {
            if (r.getStage() == null) continue;
            if (r.getCreatedAt() == null || r.getCompletedAt() == null) continue;
            LocalDateTime s = r.getCreatedAt();
            LocalDateTime e = r.getCompletedAt();
            if (e.isBefore(s)) continue;
            double hours = ChronoUnit.MINUTES.between(s, e) / 60.0;
            if (hours < 0) continue;
            String name = r.getStage().getName() != null
                    ? r.getStage().getName()
                    : ("Этап #" + r.getStage().getStageId());
            stageHours.computeIfAbsent(name, k -> new ArrayList<>()).add(hours);
        }

        List<Map<String, Object>> result = new ArrayList<>();
        for (Map.Entry<String, List<Double>> e : stageHours.entrySet()) {
            double avg = e.getValue().stream().mapToDouble(Double::doubleValue).average().orElse(0);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("stage", e.getKey());
            m.put("avgHours", Math.round(avg * 10.0) / 10.0);
            m.put("count", e.getValue().size());
            result.add(m);
        }
        result.sort((a, b) -> Double.compare((Double) b.get("avgHours"), (Double) a.get("avgHours")));
        return ResponseEntity.ok(result);
    }

    @GetMapping("/departments-load")
    public ResponseEntity<?> getDepartmentsLoad(
            @RequestHeader(value = "Authorization", required = false) String auth) {
        if (!isAuthorized(auth)) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));

        List<Document> docs = documentRepository.findAll();
        Map<Long, List<DocRoute>> routesByDoc = docRouteRepository.findAll().stream()
                .filter(r -> r.getDocument() != null && r.getDocument().getDocumentId() != null)
                .collect(Collectors.groupingBy(r -> r.getDocument().getDocumentId()));

        LocalDateTime now = LocalDateTime.now();
        Map<String, long[]> agg = new LinkedHashMap<>();

        for (Document d : docs) {
            String deptName = "Не указано";
            try {
                if (d.getAuthor() != null && d.getAuthor().getDepartment() != null
                        && d.getAuthor().getDepartment().getName() != null) {
                    deptName = d.getAuthor().getDepartment().getName();
                }
            } catch (Exception ignored) { }

            long[] arr = agg.computeIfAbsent(deptName, k -> new long[3]);
            String status = d.getStatus();

            boolean od = false;
            List<DocRoute> dr = routesByDoc.get(d.getDocumentId());
            if (dr != null && !"COMPLETED".equals(status) && !"ARCHIVED".equals(status)) {
                od = dr.stream().anyMatch(r ->
                        r.getDeadline() != null && r.getDeadline().isBefore(now)
                                && ("PENDING".equals(r.getStatus()) || "IN_PROGRESS".equals(r.getStatus())));
            }

            if ("COMPLETED".equals(status)) arr[1]++;
            else if (od) arr[2]++;
            else arr[0]++;
        }

        List<Map<String, Object>> result = new ArrayList<>();
        for (Map.Entry<String, long[]> e : agg.entrySet()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("department", e.getKey());
            m.put("inProgress", e.getValue()[0]);
            m.put("completed", e.getValue()[1]);
            m.put("overdue", e.getValue()[2]);
            result.add(m);
        }
        result.sort((a, b) -> Long.compare(
                ((Number) b.get("inProgress")).longValue() + ((Number) b.get("overdue")).longValue(),
                ((Number) a.get("inProgress")).longValue() + ((Number) a.get("overdue")).longValue()
        ));
        return ResponseEntity.ok(result);
    }

    @GetMapping("/dynamics")
    public ResponseEntity<?> getDynamics(
            @RequestHeader(value = "Authorization", required = false) String auth,
            @RequestParam(defaultValue = "month") String period) {
        if (!isAuthorized(auth)) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));

        List<Document> docs = documentRepository.findAll();
        LocalDateTime now = LocalDateTime.now();
        List<String> labels = new ArrayList<>();
        List<Long> received = new ArrayList<>();
        List<Long> completed = new ArrayList<>();

        if ("quarter".equals(period)) {
            LocalDate start = now.toLocalDate().minusMonths(21).withDayOfMonth(1);
            int startQ = (start.getMonthValue() - 1) / 3 + 1;
            int startY = start.getYear();
            for (int i = 0; i < 8; i++) {
                int q = startQ + i;
                int y = startY + (q - 1) / 4;
                int qFinal = ((q - 1) % 4) + 1;
                int yFinal = y;
                labels.add(yFinal + " Q" + qFinal);
                long rec = docs.stream().filter(d -> d.getCreatedAt() != null
                        && d.getCreatedAt().getYear() == yFinal
                        && ((d.getCreatedAt().getMonthValue() - 1) / 3 + 1) == qFinal).count();
                long comp = docs.stream().filter(d -> d.getCompletedAt() != null
                        && d.getCompletedAt().getYear() == yFinal
                        && ((d.getCompletedAt().getMonthValue() - 1) / 3 + 1) == qFinal).count();
                received.add(rec);
                completed.add(comp);
            }
        } else if ("year".equals(period)) {
            int cy = now.getYear();
            for (int i = 4; i >= 0; i--) {
                int y = cy - i;
                labels.add(String.valueOf(y));
                long rec = docs.stream().filter(d -> d.getCreatedAt() != null
                        && d.getCreatedAt().getYear() == y).count();
                long comp = docs.stream().filter(d -> d.getCompletedAt() != null
                        && d.getCompletedAt().getYear() == y).count();
                received.add(rec);
                completed.add(comp);
            }
        } else {
            YearMonth start = YearMonth.from(now).minusMonths(11);
            DateTimeFormatter fmt = DateTimeFormatter.ofPattern("MM.yyyy");
            for (int i = 0; i < 12; i++) {
                YearMonth ym = start.plusMonths(i);
                labels.add(ym.atDay(1).format(fmt));
                long rec = docs.stream().filter(d -> d.getCreatedAt() != null
                        && YearMonth.from(d.getCreatedAt()).equals(ym)).count();
                long comp = docs.stream().filter(d -> d.getCompletedAt() != null
                        && YearMonth.from(d.getCompletedAt()).equals(ym)).count();
                received.add(rec);
                completed.add(comp);
            }
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("labels", labels);
        result.put("received", received);
        result.put("completed", completed);
        return ResponseEntity.ok(result);
    }

    @GetMapping("/doc-types")
    public ResponseEntity<?> getDocTypes(
            @RequestHeader(value = "Authorization", required = false) String auth) {
        if (!isAuthorized(auth)) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));

        List<Document> docs = documentRepository.findAll();
        Map<String, Map<String, Long>> byCategory = new LinkedHashMap<>();

        for (Document d : docs) {
            String catName = "Без категории";
            String typeName = "Без типа";
            try {
                if (d.getDocumentType() != null) {
                    if (d.getDocumentType().getName() != null) typeName = d.getDocumentType().getName();
                    if (d.getDocumentType().getCategory() != null
                            && d.getDocumentType().getCategory().getName() != null) {
                        catName = d.getDocumentType().getCategory().getName();
                    }
                }
            } catch (Exception ignored) { }

            byCategory.computeIfAbsent(catName, k -> new LinkedHashMap<>())
                    .merge(typeName, 1L, Long::sum);
        }

        List<Map<String, Object>> result = new ArrayList<>();
        for (Map.Entry<String, Map<String, Long>> ce : byCategory.entrySet()) {
            for (Map.Entry<String, Long> te : ce.getValue().entrySet()) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("category", ce.getKey());
                m.put("type", te.getKey());
                m.put("count", te.getValue());
                result.add(m);
            }
        }
        result.sort((a, b) -> Long.compare((Long) b.get("count"), (Long) a.get("count")));
        return ResponseEntity.ok(result);
    }

    @GetMapping("/funnel")
    public ResponseEntity<?> getFunnel(
            @RequestHeader(value = "Authorization", required = false) String auth) {
        if (!isAuthorized(auth)) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));

        List<Document> docs = documentRepository.findAll();
        List<DocRoute> routes = docRouteRepository.findAll();

        Set<Long> sentToRoute = routes.stream()
                .filter(r -> r.getDocument() != null && r.getDocument().getDocumentId() != null)
                .map(r -> r.getDocument().getDocumentId())
                .collect(Collectors.toSet());

        Set<Long> approved = routes.stream()
                .filter(r -> r.getDocument() != null && r.getDocument().getDocumentId() != null)
                .filter(r -> r.getAction() != null && "APPROVE".equals(r.getAction().getCode()))
                .filter(r -> "COMPLETED".equals(r.getStatus()))
                .map(r -> r.getDocument().getDocumentId())
                .collect(Collectors.toSet());

        long created = docs.size();
        long sent = sentToRoute.size();
        long approvedCount = approved.size();
        long registered = docs.stream()
                .filter(d -> d.getRegistrationNumber() != null && !d.getRegistrationNumber().isBlank())
                .count();
        long executed = docs.stream()
                .filter(d -> "COMPLETED".equals(d.getStatus()))
                .count();

        List<Map<String, Object>> result = new ArrayList<>();
        result.add(funnelItem("Создано", created));
        result.add(funnelItem("Отправлено на маршрут", sent));
        result.add(funnelItem("Согласовано", approvedCount));
        result.add(funnelItem("Зарегистрировано", registered));
        result.add(funnelItem("Исполнено", executed));
        return ResponseEntity.ok(result);
    }

    private Map<String, Object> funnelItem(String name, long value) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("stage", name);
        m.put("count", value);
        return m;
    }
}