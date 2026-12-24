package com.example.kursach.controller;

import com.example.kursach.dto.UserShortDto;
import com.example.kursach.entity.*;
import com.example.kursach.repository.*;
import com.example.kursach.util.JwtUtil;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/documents")
@CrossOrigin(origins = "*")
public class DocumentController {

    private static final Logger logger = LoggerFactory.getLogger(DocumentController.class);

    private static final List<String> STAGE_ORDER =
            List.of("APPROVE", "SIGN", "REGISTER", "REVIEW", "EXECUTE", "READ");

    private static final Set<String> OVERRIDE_ACTIONS = Set.of("REJECT", "REDIRECT");
    private static final Set<String> NON_TERMINAL_ROUTE_STATUSES = Set.of("PENDING", "IN_PROGRESS", "WAITING");
    private static final Set<String> EDITABLE_DOC_STATUSES = Set.of("DRAFT", "REVISION");
    private static final Set<String> LOCKED_FILE_STATUSES = Set.of("COMPLETED", "ARCHIVED");

    private final DocumentRepository documentRepository;
    private final DocFileRepository docFileRepository;
    private final DocHistoryRepository docHistoryRepository;
    private final DocRouteRepository docRouteRepository;
    private final DocActionRepository docActionRepository;
    private final DocTypeRepository docTypeRepository;
    private final DocCategoryRepository docCategoryRepository;
    private final NomenclatureRepository nomenclatureRepository;
    private final NomenclatureCaseRepository nomenclatureCaseRepository;
    private final RouteStageRepository routeStageRepository;
    private final UserRepository userRepository;
    private final PermissionRepository permissionRepository;
    private final UserPermissionRepository userPermissionRepository;
    private final PosPermissionRepository posPermissionRepository;

    @Value("${app.upload.dir:uploads}")
    private String uploadBaseDir;

    public DocumentController(DocumentRepository documentRepository,
                              DocFileRepository docFileRepository,
                              DocHistoryRepository docHistoryRepository,
                              DocRouteRepository docRouteRepository,
                              DocActionRepository docActionRepository,
                              DocTypeRepository docTypeRepository,
                              DocCategoryRepository docCategoryRepository,
                              NomenclatureRepository nomenclatureRepository,
                              NomenclatureCaseRepository nomenclatureCaseRepository,
                              RouteStageRepository routeStageRepository,
                              UserRepository userRepository,
                              PermissionRepository permissionRepository,
                              UserPermissionRepository userPermissionRepository,
                              PosPermissionRepository posPermissionRepository) {
        this.documentRepository = documentRepository;
        this.docFileRepository = docFileRepository;
        this.docHistoryRepository = docHistoryRepository;
        this.docRouteRepository = docRouteRepository;
        this.docActionRepository = docActionRepository;
        this.docTypeRepository = docTypeRepository;
        this.docCategoryRepository = docCategoryRepository;
        this.nomenclatureRepository = nomenclatureRepository;
        this.nomenclatureCaseRepository = nomenclatureCaseRepository;
        this.routeStageRepository = routeStageRepository;
        this.userRepository = userRepository;
        this.permissionRepository = permissionRepository;
        this.userPermissionRepository = userPermissionRepository;
        this.posPermissionRepository = posPermissionRepository;
    }

    @GetMapping("/my")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getMyDocuments(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @RequestParam("type") String categoryCode,
            @RequestParam(value = "status", required = false) String statusFilter) {
        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        List<Document> docs = documentRepository.findMyDocsByCategoryCode(
                userId, user.getDepartment().getDepartmentId(), categoryCode);

        if (statusFilter != null && !statusFilter.isBlank() && !"ALL".equalsIgnoreCase(statusFilter)) {
            String sf = statusFilter.toUpperCase();
            if ("COMPLETED".equals(sf)) {
                docs = docs.stream()
                        .filter(d -> "COMPLETED".equals(d.getStatus()) || "ARCHIVED".equals(d.getStatus()))
                        .collect(Collectors.toList());
            } else if ("ACTIVE".equals(sf) || "INCOMPLETE".equals(sf)) {
                docs = docs.stream()
                        .filter(d -> !"COMPLETED".equals(d.getStatus()) && !"ARCHIVED".equals(d.getStatus()))
                        .collect(Collectors.toList());
            } else {
                docs = docs.stream()
                        .filter(d -> sf.equals(d.getStatus()))
                        .collect(Collectors.toList());
            }
        }

        for (Document d : docs) {
            if (d.getAuthor() != null) {
                d.getAuthor().getLastName();
                d.getAuthor().getFirstName();
                d.getAuthor().getMiddleName();
            }
            if (d.getCategory() != null) {
                d.getCategory().getName();
                d.getCategory().getCode();
            }
            if (d.getDocumentType() != null) {
                d.getDocumentType().getName();
                d.getDocumentType().getCode();
            }
            if (d.getDepartment() != null) {
                d.getDepartment().getName();
                d.getDepartment().getCode();
            }
        }

        return ResponseEntity.ok(docs);
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getDocumentCard(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id) {
        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(id).orElseThrow();

        if (!hasAccessToDocument(user, doc)) {
            logger.warn("Отказ доступа к документу ID={} пользователю ID={}", id, userId);
            return ResponseEntity.status(403).body(Map.of("error", "Нет доступа к документу"));
        }

        List<DocFile> files = docFileRepository.findByDocumentDocumentIdOrderByVersionNumberDesc(id);
        List<DocRoute> routes = docRouteRepository.findByDocumentDocumentIdOrderByStepNumberAsc(id);

        boolean canRegister = computeCanRegister(user, doc, routes);
        boolean canEdit = computeCanEdit(user, doc);
        boolean isAuthor = doc.getAuthor() != null
                && doc.getAuthor().getUserId().equals(userId);
        boolean isAdmin = user.getBaseRole() != null
                && "ADMIN".equals(user.getBaseRole().getCode());

        boolean canAddFile = (isAuthor || isAdmin)
                && !Set.of("COMPLETED", "ARCHIVED").contains(doc.getStatus());

        Map<String, Object> response = new HashMap<>();
        response.put("document", doc);
        response.put("files", files);
        response.put("canRegister", canRegister);
        response.put("canEdit", canEdit);
        response.put("isAuthor", isAuthor);
        response.put("isAdmin", isAdmin);
        response.put("canAddFile", canAddFile);
        response.put("isInRoute", isUserInRoute(userId, id));
        return ResponseEntity.ok(response);
    }


    @GetMapping("/search")
    @Transactional(readOnly = true)
    public ResponseEntity<?> globalSearch(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @RequestParam("q") String query) {
        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        List<Document> found = documentRepository.searchAccessible(
                query, userId, user.getDepartment().getDepartmentId(),
                PageRequest.of(0, 50));
        return ResponseEntity.ok(found);
    }

    @GetMapping("/tasks")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getMyTasks(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @RequestParam("action") String actionCode,
            @RequestParam(value = "status", required = false) String statusFilter) {
        Long userId = extractUserId(authHeader);
        List<DocRoute> routes = docRouteRepository.findTasksByUserAndAction(userId, actionCode);

        if (statusFilter != null && !statusFilter.isEmpty() && !"ALL".equalsIgnoreCase(statusFilter)) {
            if ("ACTIVE".equalsIgnoreCase(statusFilter)) {
                routes = routes.stream()
                        .filter(r -> NON_TERMINAL_ROUTE_STATUSES.contains(r.getStatus()))
                        .collect(Collectors.toList());
            } else {
                routes = routes.stream()
                        .filter(r -> r.getStatus().equalsIgnoreCase(statusFilter))
                        .collect(Collectors.toList());
            }
        }

        List<Map<String, Object>> result = new ArrayList<>();
        for (DocRoute r : routes) {
            User author = r.getDocument().getAuthor();
            String authorName = buildShortName(author);

            Map<String, Object> m = new LinkedHashMap<>();
            m.put("routeId", r.getRouteId());
            m.put("documentId", r.getDocument().getDocumentId());
            m.put("title", r.getDocument().getTitle());
            m.put("status", r.getDocument().getStatus());
            m.put("routeStatus", r.getStatus());
            m.put("registrationNumber", r.getDocument().getRegistrationNumber());
            m.put("createdAt", r.getDocument().getCreatedAt());
            m.put("completedAt", r.getCompletedAt());
            m.put("deadline", r.getDeadline());
            m.put("stepNumber", r.getStepNumber());
            m.put("authorName", authorName);
            result.add(m);
        }
        return ResponseEntity.ok(result);
    }

    @PostMapping("/eligible-users")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getEligibleUsers(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @RequestBody Map<String, Object> body) {
        Long userId = extractUserId(authHeader);
        User currentUser = userRepository.findById(userId).orElseThrow();

        Long docId = asLong(body.get("documentId"));
        String actionCode = (String) body.get("actionCode");

        if (docId == null || actionCode == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Не указан documentId или actionCode"));
        }

        Document doc = documentRepository.findById(docId).orElseThrow();

        if (!hasAccessToDocument(currentUser, doc)) {
            return ResponseEntity.status(403).body(Map.of("error", "Нет доступа к документу"));
        }

        List<User> allActive = userRepository.findByIsActiveTrue();
        List<UserShortDto> eligible = allActive.stream()
                .filter(u -> hasPermission(u, actionCode, doc))
                .map(UserShortDto::from)
                .collect(Collectors.toList());

        return ResponseEntity.ok(eligible);
    }

    @PostMapping("/{id}/mark-read")
    @Transactional
    public ResponseEntity<?> markAsRead(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id) {

        Long userId = extractUserId(authHeader);
        Document doc = documentRepository.findById(id).orElseThrow();

        User user = userRepository.findById(userId).orElse(null);
        if (user == null || !hasAccessToDocument(user, doc)) {
            return ResponseEntity.status(403).body(Map.of("error", "Нет доступа"));
        }

        List<DocRoute> routes = docRouteRepository
                .findByDocumentDocumentIdOrderByStepNumberAsc(id);

        LocalDateTime now = LocalDateTime.now();
        int activated = 0;

        for (DocRoute r : routes) {
            if (!r.getAssignedUser().getUserId().equals(userId)) continue;
            if (!"PENDING".equals(r.getStatus())) continue;

            boolean earlierActive = routes.stream()
                    .filter(other -> other.getStepNumber() < r.getStepNumber())
                    .anyMatch(other -> NON_TERMINAL_ROUTE_STATUSES.contains(other.getStatus()));
            if (earlierActive) continue;

            r.setStatus("IN_PROGRESS");
            if (r.getStartedAt() == null) r.setStartedAt(now);
            docRouteRepository.save(r);
            activated++;
        }

        return ResponseEntity.ok(Map.of(
                "activated", activated,
                "message", activated > 0
                        ? "Задача переведена в статус «В процессе»"
                        : "Активных задач для прочтения не найдено"
        ));
    }

    @PostMapping
    @Transactional
    public ResponseEntity<?> createDocument(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @RequestBody Map<String, Object> body) {

        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();

        if (body.get("categoryId") == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Категория обязательна"));
        }
        if (body.get("typeId") == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Тип документа обязателен"));
        }

        Object nomIdObj = body.get("nomenclatureId");
        if (nomIdObj == null) nomIdObj = body.get("caseId");
        if (nomIdObj == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Номенклатура дел обязательна"));
        }

        DocCategory category = docCategoryRepository.findById(asLong(body.get("categoryId")))
                .orElseThrow(() -> new IllegalArgumentException("Категория не найдена"));
        DocType type = docTypeRepository.findById(asLong(body.get("typeId")))
                .orElseThrow(() -> new IllegalArgumentException("Тип не найден"));
        NomenclatureCase nomCase = resolveNomenclatureCase(nomIdObj);
        if (nomCase == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Номенклатура дел не найдена"));
        }

        if (type.getCategory() == null
                || !type.getCategory().getCategoryId().equals(category.getCategoryId())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Тип документа не относится к выбранной категории"));
        }

        if (nomCase.getNomenclature() == null
                || nomCase.getNomenclature().getDepartment() == null
                || !nomCase.getNomenclature().getDepartment().getDepartmentId()
                .equals(user.getDepartment().getDepartmentId())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Номенклатура принадлежит другому подразделению"));
        }

        Document doc = new Document();

        String initial = user.getFirstName() != null && !user.getFirstName().isEmpty() ? user.getFirstName().substring(0, 1) + "." : "";
        String middle = user.getMiddleName() != null && !user.getMiddleName().isEmpty() ? user.getMiddleName().substring(0, 1) + "." : "";
        String generatedTitle = String.format("%s %s от %s %s %s",
                category.getName(),
                type.getName(),
                user.getLastName(),
                initial,
                middle
        ).replaceAll("\\s+", " ").trim();

        doc.setTitle(generatedTitle);
        doc.setContent((String) body.getOrDefault("content", ""));
        doc.setCategory(category);
        doc.setDocumentType(type);
        doc.setNomenclature(nomCase);
        doc.setAuthor(user);
        doc.setDepartment(user.getDepartment());
        doc.setSector(user.getSector());
        doc.setCreatedAt(LocalDateTime.now());
        doc.setUpdatedAt(LocalDateTime.now());
        doc.setStatus("DRAFT");

        documentRepository.save(doc);
        logHistory(doc, user, "CREATE", null);
        return ResponseEntity.ok(doc);
    }

    @PutMapping("/{id}")
    @Transactional
    public ResponseEntity<?> editDocument(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id,
            @RequestBody Map<String, Object> body) {

        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(id).orElseThrow();

        boolean isAuthor = doc.getAuthor() != null
                && doc.getAuthor().getUserId().equals(userId);
        boolean isAdmin = user.getBaseRole() != null
                && "ADMIN".equals(user.getBaseRole().getCode());
        if (!isAuthor && !isAdmin) {
            return ResponseEntity.status(403)
                    .body(Map.of("error", "Нет прав на редактирование. Вы не автор и не администратор."));
        }
        if (!EDITABLE_DOC_STATUSES.contains(doc.getStatus())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Редактирование возможно только в черновике или на доработке"));
        }

        if (body.containsKey("title") && body.get("title") != null) {
            String newTitle = body.get("title").toString().trim();
            if (!newTitle.isEmpty()) {
                doc.setTitle(newTitle);
            }
        }
        if (body.containsKey("content")) {
            doc.setContent((String) body.get("content"));
        }

        DocCategory newCategory = doc.getCategory();
        DocType newType = doc.getDocumentType();

        if (body.containsKey("categoryId") && body.get("categoryId") != null) {
            newCategory = docCategoryRepository.findById(asLong(body.get("categoryId"))).orElse(null);
            if (newCategory == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Категория не найдена"));
            }
        }
        if (body.containsKey("typeId") && body.get("typeId") != null) {
            newType = docTypeRepository.findById(asLong(body.get("typeId"))).orElse(null);
            if (newType == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Тип не найден"));
            }
        }
        if (newType != null && newCategory != null
                && (newType.getCategory() == null
                || !newType.getCategory().getCategoryId().equals(newCategory.getCategoryId()))) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Тип не относится к выбранной категории"));
        }
        doc.setCategory(newCategory);
        doc.setDocumentType(newType);

        Object nomIdObj = body.get("nomenclatureId");
        if (nomIdObj == null) nomIdObj = body.get("caseId");
        if (nomIdObj != null) {
            NomenclatureCase nomCase = resolveNomenclatureCase(nomIdObj);
            if (nomCase == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Номенклатура не найдена"));
            }
            if (nomCase.getNomenclature() == null
                    || nomCase.getNomenclature().getDepartment() == null
                    || !nomCase.getNomenclature().getDepartment().getDepartmentId()
                    .equals(user.getDepartment().getDepartmentId())) {
                return ResponseEntity.badRequest()
                        .body(Map.of("error", "Номенклатура принадлежит другому подразделению"));
            }
            doc.setNomenclature(nomCase);
        }

        doc.setUpdatedAt(LocalDateTime.now());
        documentRepository.save(doc);
        logHistory(doc, user, "EDIT", null);
        return ResponseEntity.ok(doc);
    }

    @PostMapping(value = "/{id}/files", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    public ResponseEntity<?> uploadFile(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id,
            @RequestParam("file") MultipartFile file) throws IOException {

        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(id).orElseThrow();

        boolean isAuthor = doc.getAuthor().getUserId().equals(userId);
        boolean isAdmin = "ADMIN".equals(user.getBaseRole().getCode());
        if (!isAuthor && !isAdmin) {
            return ResponseEntity.status(403).body(Map.of("error", "Нет прав на добавление файла"));
        }
        if (LOCKED_FILE_STATUSES.contains(doc.getStatus())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Нельзя изменять файлы завершённого документа"));
        }
        if (file.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Файл пустой"));
        }

        String originalName = file.getOriginalFilename();
        if (originalName == null || originalName.isBlank()) originalName = "file";
        String ext = originalName.contains(".")
                ? originalName.substring(originalName.lastIndexOf('.')) : "";
        String storedName = UUID.randomUUID() + ext;

        Path uploadDir = Paths.get(uploadBaseDir).toAbsolutePath().normalize();
        Files.createDirectories(uploadDir);
        Path target = uploadDir.resolve(storedName).normalize();
        if (!target.startsWith(uploadDir)) {
            return ResponseEntity.badRequest().body(Map.of("error", "Небезопасное имя файла"));
        }
        Files.copy(file.getInputStream(), target, StandardCopyOption.REPLACE_EXISTING);

        docFileRepository.findByDocumentDocumentIdAndIsCurrentTrue(id).forEach(f -> {
            f.setIsCurrent(false);
            docFileRepository.save(f);
        });

        DocFile docFile = new DocFile();
        docFile.setDocument(doc);
        docFile.setFileName(originalName);
        docFile.setFilePath(storedName);
        docFile.setFileSize(file.getSize());
        docFile.setMimeType(file.getContentType());
        docFile.setUploadedBy(user);
        docFile.setUploadedAt(LocalDateTime.now());

        Integer maxVersion = docFileRepository.findTopByDocumentDocumentIdOrderByVersionNumberDesc(id)
                .map(DocFile::getVersionNumber).orElse(0);
        docFile.setVersionNumber(maxVersion + 1);
        docFile.setIsCurrent(true);

        docFileRepository.save(docFile);
        logHistory(doc, user, "ADD_FILE", originalName);
        return ResponseEntity.ok(docFile);
    }

    @GetMapping("/{id}/files/{fileId}/download")
    public ResponseEntity<?> downloadFile(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id,
            @PathVariable Long fileId) throws IOException {

        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(id).orElseThrow();
        if (!hasAccessToDocument(user, doc)) {
            return ResponseEntity.status(403).body(Map.of("error", "Нет доступа"));
        }

        DocFile docFile = docFileRepository.findById(fileId).orElseThrow();
        if (!docFile.getDocument().getDocumentId().equals(id)) {
            return ResponseEntity.badRequest().body(Map.of("error", "Файл не относится к документу"));
        }

        Path path = Paths.get(uploadBaseDir).toAbsolutePath().normalize()
                .resolve(docFile.getFilePath()).normalize();
        Resource resource = new FileSystemResource(path);
        if (!resource.exists()) {
            return ResponseEntity.status(404).body(Map.of("error", "Файл не найден на диске"));
        }

        String mime = docFile.getMimeType() != null ? docFile.getMimeType() : "application/octet-stream";
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"" + docFile.getFileName() + "\"")
                .contentType(MediaType.parseMediaType(mime))
                .body(resource);
    }

    @GetMapping("/{id}/preview-reg-number")
    @Transactional(readOnly = true)
    public ResponseEntity<?> previewRegNumber(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id) {
        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(id).orElseThrow();

        if (!hasAccessToDocument(user, doc)) {
            return ResponseEntity.status(403).body(Map.of("error", "Нет доступа"));
        }

        if (doc.getNomenclature() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Нет номенклатуры"));
        }

        String deptCode = doc.getDepartment().getCode();
        String caseCode = doc.getNomenclature().getCaseCode();
        long seq = documentRepository.countRegistrationsByDeptAndCase(
                doc.getDepartment().getDepartmentId(),
                doc.getNomenclature().getCaseId()) + 1;

        String regNumber = String.format("%s-%s/%03d", deptCode, caseCode, seq);

        Optional<LocalDate> lastDate = documentRepository.findLastRegistrationDate(
                doc.getDepartment().getDepartmentId(), doc.getNomenclature().getCaseId());

        Map<String, Object> result = new HashMap<>();
        result.put("regNumber", regNumber);
        result.put("lastRegistrationDate", lastDate.map(LocalDate::toString).orElse(null));
        return ResponseEntity.ok(result);
    }

    @PostMapping("/{id}/route")
    @Transactional
    public ResponseEntity<?> createRoute(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id,
            @RequestBody Map<String, Object> body) {

        Long userId = extractUserId(authHeader);
        User author = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(id).orElseThrow();

        if (doc.getAuthor() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "У документа не указан автор"));
        }

        boolean isAuthor = doc.getAuthor().getUserId().equals(userId);
        boolean isAdmin = "ADMIN".equals(author.getBaseRole().getCode());
        if (!isAuthor && !isAdmin) {
            return ResponseEntity.status(403)
                    .body(Map.of("error", "Только автор или администратор может создать маршрут"));
        }

        if (Set.of("COMPLETED", "ARCHIVED").contains(doc.getStatus())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Нельзя создать маршрут для завершённого или архивного документа"));
        }

        boolean isPaperFlow = Boolean.TRUE.equals(body.get("isPaperFlow"));

        List<DocRoute> previousRoutes = docRouteRepository.findByDocumentDocumentIdOrderByStepNumberAsc(id);
        LocalDateTime now = LocalDateTime.now();

        int maxStep = previousRoutes.stream()
                .mapToInt(r -> r.getStepNumber() == null ? 0 : r.getStepNumber())
                .max()
                .orElse(0);
        int step = maxStep + 1;

        final boolean hasEarlierActive = previousRoutes.stream()
                .anyMatch(r -> NON_TERMINAL_ROUTE_STATUSES.contains(r.getStatus()));

        Object stagesObj = body.get("stages");
        if (!(stagesObj instanceof List)) {
            return ResponseEntity.badRequest().body(Map.of("error", "Поле stages должно быть массивом"));
        }
        @SuppressWarnings("unchecked")
        List<Object> rawStages = (List<Object>) stagesObj;
        if (rawStages.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Маршрут не может быть пустым"));
        }

        boolean firstActiveSet = false;

        if (isPaperFlow) {
            String approveStageCode = (String) body.getOrDefault("paperApproveStageCode", "APPROVE");
            String signStageCode = (String) body.getOrDefault("paperSignStageCode", "SIGN");
            String approveActionCode = (String) body.getOrDefault("paperApproveActionCode", "APPROVE");
            String signActionCode = (String) body.getOrDefault("paperSignActionCode", "SIGN");

            Long approverId = asLong(body.get("paperApproverId"));
            Long signerId = asLong(body.get("paperSignerId"));

            if (approverId == null || signerId == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Укажите, кто согласовал и подписал документ на бумаге"));
            }

            User approver = userRepository.findById(approverId)
                    .orElseThrow(() -> new IllegalArgumentException("Согласующий не найден"));
            User signer = userRepository.findById(signerId)
                    .orElseThrow(() -> new IllegalArgumentException("Подписант не найден"));

            RouteStage appStage = routeStageRepository.findByCode(approveStageCode)
                    .orElseThrow(() -> new IllegalArgumentException("Неизвестный этап: " + approveStageCode));
            DocAction appAction = docActionRepository.findByCode(approveActionCode)
                    .orElseThrow(() -> new IllegalArgumentException("Неизвестное действие: " + approveActionCode));

            DocRoute approveRoute = new DocRoute();
            approveRoute.setDocument(doc);
            approveRoute.setStage(appStage);
            approveRoute.setAction(appAction);
            approveRoute.setAssignedUser(approver);
            approveRoute.setStepNumber(step++);
            approveRoute.setStatus("COMPLETED");
            approveRoute.setCreatedAt(now);
            approveRoute.setStartedAt(now);
            approveRoute.setCompletedAt(now);
            approveRoute.setComment("Выполнено на бумаге");
            docRouteRepository.save(approveRoute);

            RouteStage sStage = routeStageRepository.findByCode(signStageCode)
                    .orElseThrow(() -> new IllegalArgumentException("Неизвестный этап: " + signStageCode));
            DocAction sAction = docActionRepository.findByCode(signActionCode)
                    .orElseThrow(() -> new IllegalArgumentException("Неизвестное действие: " + signActionCode));

            DocRoute signRoute = new DocRoute();
            signRoute.setDocument(doc);
            signRoute.setStage(sStage);
            signRoute.setAction(sAction);
            signRoute.setAssignedUser(signer);
            signRoute.setStepNumber(step++);
            signRoute.setStatus("COMPLETED");
            signRoute.setCreatedAt(now);
            signRoute.setStartedAt(now);
            signRoute.setCompletedAt(now);
            signRoute.setComment("Выполнено на бумаге");
            docRouteRepository.save(signRoute);
        }

        List<Map<String, Object>> stages = new ArrayList<>();
        for (Object o : rawStages) {
            if (!(o instanceof Map)) {
                return ResponseEntity.badRequest().body(Map.of("error", "Некорректный формат этапа маршрута"));
            }
            @SuppressWarnings("unchecked")
            Map<String, Object> m = (Map<String, Object>) o;
            stages.add(m);
        }

        int prevIdx = -1;
        for (Map<String, Object> s : stages) {
            String action = (String) s.get("actionCode");
            if (action == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Не указан код действия для этапа"));
            }
            int idx = STAGE_ORDER.indexOf(action);
            if (idx < 0) {
                return ResponseEntity.badRequest().body(Map.of("error", "Недопустимое действие: " + action));
            }
            if (idx <= prevIdx) {
                return ResponseEntity.badRequest().body(Map.of("error", "Нарушена последовательность: " + action));
            }
            prevIdx = idx;
        }

        LocalDateTime previousDeadline = null;

        for (Map<String, Object> stageMap : stages) {
            Long assigneeId = asLong(stageMap.get("assigneeId"));
            String stageCode = (String) stageMap.get("stageCode");
            String actionCode = (String) stageMap.get("actionCode");

            if (assigneeId == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Не указан исполнитель для этапа " + actionCode));
            }
            User assignee = userRepository.findById(assigneeId).orElse(null);
            if (assignee == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Пользователь не найден"));
            }
            if (!Boolean.TRUE.equals(assignee.getIsActive())) {
                return ResponseEntity.badRequest().body(Map.of("error", "Пользователь " + assignee.getTabNumber() + " деактивирован"));
            }
            if (!hasPermission(assignee, actionCode, doc)) {
                return ResponseEntity.status(403).body(Map.of("error", "У пользователя " + assignee.getTabNumber() + " нет полномочий на " + actionCode));
            }

            if (stageMap.get("deadline") == null || stageMap.get("deadline").toString().isBlank()) {
                return ResponseEntity.badRequest().body(Map.of("error", "Не указан срок для этапа " + actionCode));
            }
            LocalDateTime deadline;
            try {
                deadline = LocalDateTime.parse(stageMap.get("deadline").toString());
            } catch (DateTimeParseException e) {
                return ResponseEntity.badRequest().body(Map.of("error", "Неверный формат срока для этапа " + actionCode));
            }
            if (deadline.isBefore(LocalDateTime.now())) {
                return ResponseEntity.badRequest().body(Map.of("error", "Срок не может быть в прошлом (" + actionCode + ")"));
            }
            if (previousDeadline != null && deadline.isBefore(previousDeadline)) {
                return ResponseEntity.badRequest().body(Map.of("error", "Срок этапа " + actionCode + " не может быть раньше предыдущего"));
            }
            previousDeadline = deadline;

            DocRoute route = new DocRoute();
            route.setDocument(doc);
            route.setStage(routeStageRepository.findByCode(stageCode)
                    .orElseThrow(() -> new IllegalArgumentException("Неизвестный этап: " + stageCode)));
            route.setAction(docActionRepository.findByCode(actionCode)
                    .orElseThrow(() -> new IllegalArgumentException("Неизвестное действие: " + actionCode)));
            route.setAssignedUser(assignee);
            route.setStepNumber(step);
            route.setCreatedAt(now);
            route.setDeadline(deadline);


            if (!firstActiveSet) {
                if (hasEarlierActive) {
                    route.setStatus("WAITING");
                } else {
                    route.setStatus("PENDING");
                    route.setStartedAt(now);
                }
                firstActiveSet = true;
            } else {
                route.setStatus("WAITING");
            }

            docRouteRepository.save(route);
            step++;
        }

        if (previousDeadline != null) {
            if (doc.getDeadline() == null || previousDeadline.isAfter(doc.getDeadline())) {
                doc.setDeadline(previousDeadline);
            }
        }

        doc.setStatus("IN_PROGRESS");
        doc.setUpdatedAt(now);
        documentRepository.save(doc);
        logHistory(doc, author, "ROUTE", null);

        return ResponseEntity.ok(Map.of("message", "Маршрут успешно создан"));
    }

    @PostMapping("/{id}/register")
    @Transactional
    public ResponseEntity<?> registerDocument(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id) {

        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(id).orElseThrow();

        if (doc.getRegistrationNumber() != null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Документ уже зарегистрирован"));
        }
        if (doc.getNomenclature() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "У документа не задана номенклатура дел"));
        }

        boolean isDraft = "DRAFT".equals(doc.getStatus());
        if (!"IN_PROGRESS".equals(doc.getStatus()) && !isDraft) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Регистрация возможна только для черновика или документа в работе"));
        }
        if (!hasPermission(user, "REGISTER", doc)) {
            return ResponseEntity.status(403)
                    .body(Map.of("error", "Недостаточно полномочий для регистрации"));
        }

        List<DocRoute> routes = docRouteRepository.findByDocumentDocumentIdOrderByStepNumberAsc(id);

        if (!isDraft) {
            boolean approveDone = routes.stream()
                    .anyMatch(r -> "APPROVE".equals(r.getAction().getCode())
                            && "COMPLETED".equals(r.getStatus()));
            boolean signDone = routes.stream()
                    .anyMatch(r -> "SIGN".equals(r.getAction().getCode())
                            && "COMPLETED".equals(r.getStatus()));
            boolean reviewExists = routes.stream()
                    .anyMatch(r -> "REVIEW".equals(r.getAction().getCode()));

            if (!approveDone || !signDone) {
                return ResponseEntity.badRequest()
                        .body(Map.of("error", "Сначала должны быть завершены согласование и подписание"));
            }
            if (!reviewExists) {
                return ResponseEntity.badRequest()
                        .body(Map.of("error", "В маршруте отсутствует этап рассмотрения"));
            }
        }

        DocRoute registerRoute = routes.stream()
                .filter(r -> "REGISTER".equals(r.getAction().getCode()))
                .filter(r -> NON_TERMINAL_ROUTE_STATUSES.contains(r.getStatus()))
                .findFirst().orElse(null);

        boolean isAdmin = "ADMIN".equals(user.getBaseRole().getCode());
        if (registerRoute != null && !isAdmin
                && !registerRoute.getAssignedUser().getUserId().equals(userId)) {
            return ResponseEntity.status(403)
                    .body(Map.of("error", "Вы не назначены регистратором по этому документу"));
        }

        NomenclatureCase lockedNom = nomenclatureCaseRepository
                .findByIdForUpdate(doc.getNomenclature().getCaseId())
                .orElseThrow(() -> new IllegalArgumentException("Номенклатура дел не найдена"));

        String deptCode = doc.getDepartment().getCode();
        String caseCode = lockedNom.getCaseCode();
        long seq = documentRepository.countRegistrationsByDeptAndCase(
                doc.getDepartment().getDepartmentId(),
                lockedNom.getCaseId()) + 1;

        String regNumber = String.format("%s-%s/%03d", deptCode, caseCode, seq);

        if (documentRepository.findByRegistrationNumber(regNumber).isPresent()) {
            return ResponseEntity.status(409)
                    .body(Map.of("error", "Регистрационный номер уже существует, повторите"));
        }

        LocalDateTime now = LocalDateTime.now();
        doc.setRegistrationNumber(regNumber);
        doc.setRegistrationDate(LocalDate.now());

        doc.setTitle(doc.getTitle() + " № " + regNumber + " от " + LocalDate.now());

        doc.setUpdatedAt(now);
        documentRepository.save(doc);

        if (registerRoute != null) {
            registerRoute.setStatus("COMPLETED");
            registerRoute.setCompletedAt(now);
            docRouteRepository.save(registerRoute);
        }

        boolean reviewActivated = false;
        for (DocRoute r : routes) {
            if ("REVIEW".equals(r.getAction().getCode()) && "WAITING".equals(r.getStatus())) {
                r.setStatus("PENDING");
                r.setStartedAt(now);
                docRouteRepository.save(r);
                reviewActivated = true;
                break;
            }
        }

        if (isDraft && routes.isEmpty()) {
            doc.setStatus("IN_PROGRESS");
            documentRepository.save(doc);
        }

        logHistory(doc, user, "REGISTER", null);
        return ResponseEntity.ok(Map.of(
                "message", "Документ зарегистрирован",
                "registrationNumber", regNumber,
                "registrationDate", doc.getRegistrationDate().toString(),
                "reviewActivated", reviewActivated
        ));
    }

    @PostMapping("/{id}/action")
    @Transactional
    public ResponseEntity<?> performAction(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id,
            @RequestBody Map<String, Object> body) {

        Long userId = extractUserId(authHeader);
        String actionCode = (String) body.get("actionCode");
        String comment = (String) body.get("comment");

        if (actionCode == null || actionCode.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Не указан actionCode"));
        }

        if ("REGISTER".equals(actionCode)) {
            return registerDocument(authHeader, id);
        }

        User user = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(id).orElseThrow();

        DocRoute activeRoute;
        Object routeIdObj = body.get("routeId");
        if (routeIdObj != null && !routeIdObj.toString().isBlank()) {
            Long routeId = asLong(routeIdObj);
            activeRoute = docRouteRepository.findById(routeId).orElse(null);
            if (activeRoute == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Маршрут не найден"));
            }
            if (!activeRoute.getDocument().getDocumentId().equals(id)) {
                return ResponseEntity.badRequest().body(Map.of("error", "Маршрут не относится к документу"));
            }
            if (!activeRoute.getAssignedUser().getUserId().equals(userId)) {
                return ResponseEntity.status(403).body(Map.of("error", "Маршрут назначен другому пользователю"));
            }
            if (!Set.of("PENDING", "IN_PROGRESS").contains(activeRoute.getStatus())) {
                return ResponseEntity.badRequest().body(Map.of("error", "Маршрут уже завершён"));
            }
        } else {
            if (OVERRIDE_ACTIONS.contains(actionCode)) {
                return ResponseEntity.badRequest()
                        .body(Map.of("error", "Для действия " + actionCode + " обязателен routeId"));
            }
            activeRoute = docRouteRepository
                    .findActiveRouteByUserAndAction(id, userId, actionCode)
                    .orElse(null);
            if (activeRoute == null) {
                return ResponseEntity.badRequest()
                        .body(Map.of("error", "Нет активной задачи по этому документу для вас"));
            }
        }

        String originalAction = activeRoute.getAction().getCode();

        if (!OVERRIDE_ACTIONS.contains(actionCode) && !originalAction.equals(actionCode)) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Действие " + actionCode + " не соответствует этапу " + originalAction));
        }

        if ("REJECT".equals(actionCode) && (comment == null || comment.isBlank())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Комментарий обязателен при отклонении"));
        }

        if (!OVERRIDE_ACTIONS.contains(actionCode) && !hasPermission(user, actionCode, doc)) {
            return ResponseEntity.status(403)
                    .body(Map.of("error", "Недостаточно полномочий для действия " + actionCode));
        }

        List<DocRoute> allRoutes = docRouteRepository.findByDocumentDocumentIdOrderByStepNumberAsc(id);

        boolean hasEarlierActive = allRoutes.stream()
                .filter(r -> r.getStepNumber() < activeRoute.getStepNumber())
                .anyMatch(r -> NON_TERMINAL_ROUTE_STATUSES.contains(r.getStatus()));
        if (hasEarlierActive) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Предыдущие этапы маршрута не завершены"));
        }

        if ("REVIEW".equals(actionCode) && doc.getRegistrationNumber() == null) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Документ ещё не зарегистрирован"));
        }

        LocalDateTime now = LocalDateTime.now();

        if ("REJECT".equals(actionCode)) {
            activeRoute.setStatus("REJECTED");
            activeRoute.setComment(comment);
            activeRoute.setCompletedAt(now);
            docRouteRepository.save(activeRoute);

            for (DocRoute r : allRoutes) {
                if (r.getStepNumber() > activeRoute.getStepNumber()
                        && NON_TERMINAL_ROUTE_STATUSES.contains(r.getStatus())) {
                    r.setStatus("CANCELLED");
                    r.setCompletedAt(now);
                    docRouteRepository.save(r);
                }
            }

            doc.setStatus("REVISION");
            doc.setUpdatedAt(now);
            documentRepository.save(doc);
            logHistory(doc, user, actionCode, comment);
            return ResponseEntity.ok(Map.of("message", "Документ отклонён и возвращён автору"));
        }

        if ("REDIRECT".equals(actionCode)) {
            if (body.get("newAssigneeId") == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Не указан новый исполнитель"));
            }
            Long newAssigneeId = asLong(body.get("newAssigneeId"));
            User newAssignee = userRepository.findById(newAssigneeId).orElse(null);
            if (newAssignee == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "Пользователь не найден"));
            }
            if (!Boolean.TRUE.equals(newAssignee.getIsActive())) {
                return ResponseEntity.badRequest()
                        .body(Map.of("error", "Новый исполнитель деактивирован"));
            }
            if (!hasPermission(newAssignee, originalAction, doc)) {
                return ResponseEntity.status(403)
                        .body(Map.of("error", "У нового исполнителя нет полномочий на " + originalAction));
            }
            if (newAssignee.getUserId().equals(userId)) {
                return ResponseEntity.badRequest().body(Map.of("error", "Нельзя перенаправить на себя"));
            }

            activeRoute.setStatus("COMPLETED");
            activeRoute.setComment(comment);
            activeRoute.setCompletedAt(now);
            docRouteRepository.save(activeRoute);

            DocRoute newRoute = new DocRoute();
            newRoute.setDocument(doc);
            newRoute.setParentRoute(activeRoute);
            newRoute.setStage(activeRoute.getStage());
            newRoute.setAction(activeRoute.getAction());
            newRoute.setAssignedUser(newAssignee);
            newRoute.setStepNumber(activeRoute.getStepNumber());
            newRoute.setStatus("PENDING");
            newRoute.setCreatedAt(now);
            newRoute.setStartedAt(now);
            newRoute.setDeadline(activeRoute.getDeadline());
            docRouteRepository.save(newRoute);

            doc.setUpdatedAt(now);
            documentRepository.save(doc);
            logHistory(doc, user, actionCode, comment);
            return ResponseEntity.ok(Map.of("message", "Задача перенаправлена"));
        }

        if ("REVIEW".equals(actionCode)) {
            List<Object> executorIdsObj = (List<Object>) body.get("executorIds");
            if (executorIdsObj == null || executorIdsObj.isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("error", "Не выбран ни один исполнитель"));
            }

            String followUpActionCode = "ADMINISTRATIVE".equals(doc.getCategory().getCode()) ? "EXECUTE" : "READ";
            DocAction followUpAction = docActionRepository.findByCode(followUpActionCode)
                    .orElseThrow(() -> new IllegalArgumentException("Действие " + followUpActionCode + " не найдено"));
            RouteStage followUpStage = routeStageRepository.findByCode(followUpActionCode)
                    .orElseThrow(() -> new IllegalArgumentException("Этап " + followUpActionCode + " не найден"));

            for (Object execIdObj : executorIdsObj) {
                Long newAssigneeId = asLong(execIdObj);
                User newAssignee = userRepository.findById(newAssigneeId).orElse(null);
                if (newAssignee == null || !Boolean.TRUE.equals(newAssignee.getIsActive())) {
                    return ResponseEntity.badRequest().body(Map.of("error", "Выбранный исполнитель не найден или деактивирован"));
                }
                if (!hasPermission(newAssignee, followUpActionCode, doc)) {
                    return ResponseEntity.status(403).body(Map.of("error", "У пользователя " + newAssignee.getTabNumber() + " нет полномочий на " + followUpActionCode));
                }

                DocRoute newRoute = new DocRoute();
                newRoute.setDocument(doc);
                newRoute.setStage(followUpStage);
                newRoute.setAction(followUpAction);
                newRoute.setAssignedUser(newAssignee);
                newRoute.setStepNumber(activeRoute.getStepNumber() + 1);
                newRoute.setStatus("PENDING");
                newRoute.setCreatedAt(now);
                newRoute.setStartedAt(now);

                String deadlineStr = (String) body.get("deadline");
                if (deadlineStr != null && !deadlineStr.isEmpty()) {
                    try {
                        newRoute.setDeadline(LocalDateTime.parse(deadlineStr));
                    } catch (DateTimeParseException e) {
                        return ResponseEntity.badRequest().body(Map.of("error", "Неверный формат срока исполнения"));
                    }
                } else {
                    newRoute.setDeadline(now.plusDays(7));
                }

                docRouteRepository.save(newRoute);
            }
        }

        activeRoute.setStatus("COMPLETED");
        activeRoute.setComment(comment);
        activeRoute.setCompletedAt(now);
        docRouteRepository.save(activeRoute);

        List<DocRoute> fresh = docRouteRepository.findByDocumentDocumentIdOrderByStepNumberAsc(id);

        if (!"REVIEW".equals(actionCode)) {
            Optional<DocRoute> nextWaiting = fresh.stream()
                    .filter(r -> r.getStepNumber() > activeRoute.getStepNumber())
                    .filter(r -> "WAITING".equals(r.getStatus()))
                    .filter(r -> !"REVIEW".equals(r.getAction().getCode()))
                    .min(Comparator.comparingInt(DocRoute::getStepNumber));
            nextWaiting.ifPresent(r -> {
                r.setStatus("PENDING");
                r.setStartedAt(now);
                docRouteRepository.save(r);
            });
        }

        boolean anyActive = docRouteRepository.findByDocumentDocumentIdOrderByStepNumberAsc(id)
                .stream().anyMatch(r -> NON_TERMINAL_ROUTE_STATUSES.contains(r.getStatus()));
        if (!anyActive) {
            doc.setStatus("COMPLETED");
            doc.setCompletedAt(now);
        }
        doc.setUpdatedAt(now);
        documentRepository.save(doc);
        logHistory(doc, user, actionCode, comment);

        return ResponseEntity.ok(Map.of("message", "Действие выполнено успешно"));
    }

    @GetMapping("/{id}/history")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getHistory(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id) {
        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(id).orElseThrow();
        if (!hasAccessToDocument(user, doc)) {
            return ResponseEntity.status(403).body(Map.of("error", "Нет доступа"));
        }
        return ResponseEntity.ok(docHistoryRepository.findByDocumentDocumentIdOrderByCreatedAtDesc(id));
    }

    @GetMapping("/{id}/routes")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getDocumentRoutes(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @PathVariable Long id) {
        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(id).orElseThrow();
        if (!hasAccessToDocument(user, doc)) {
            return ResponseEntity.status(403).body(Map.of("error", "Нет доступа"));
        }
        return ResponseEntity.ok(docRouteRepository.findByDocumentDocumentIdOrderByStepNumberAsc(id));
    }

    @GetMapping({"/categories", "/form/categories"})
    @Transactional(readOnly = true)
    public ResponseEntity<?> getCategoriesForForm(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader) {
        extractUserId(authHeader);

        List<Map<String, Object>> result = docCategoryRepository.findAll().stream()
                .filter(c -> c.getIsActive() == null || Boolean.TRUE.equals(c.getIsActive()))
                .sorted(Comparator.comparing((DocCategory c) ->
                        c.getName() == null ? "" : c.getName()))
                .map(c -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("categoryId", c.getCategoryId());
                    m.put("code", c.getCode());
                    m.put("name", c.getName());
                    m.put("isActive", c.getIsActive());
                    return m;
                })
                .collect(Collectors.toList());

        return ResponseEntity.ok(result);
    }

    /**
     * GET /api/documents/types?categoryId=X
     * GET /api/documents/form/types?categoryId=X
     * Возвращает типы документов (опционально отфильтрованные по категории).
     */
    @GetMapping({"/types", "/form/types"})
    @Transactional(readOnly = true)
    public ResponseEntity<?> getTypesForForm(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader,
            @RequestParam(value = "categoryId", required = false) Long categoryId) {
        extractUserId(authHeader);

        List<Map<String, Object>> result = docTypeRepository.findAll().stream()
                .filter(t -> t.getIsActive() == null || Boolean.TRUE.equals(t.getIsActive()))
                .filter(t -> categoryId == null
                        || (t.getCategory() != null
                        && t.getCategory().getCategoryId().equals(categoryId)))
                .sorted(Comparator.comparing((DocType t) ->
                        t.getName() == null ? "" : t.getName()))
                .map(t -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("documentTypeId", t.getDocumentTypeId());
                    m.put("code", t.getCode());
                    m.put("name", t.getName());
                    m.put("categoryId", t.getCategory() != null
                            ? t.getCategory().getCategoryId() : null);
                    m.put("isActive", t.getIsActive());
                    return m;
                })
                .collect(Collectors.toList());

        return ResponseEntity.ok(result);
    }

    /**
     * GET /api/documents/nomenclatures
     * GET /api/documents/form/nomenclatures
     * Возвращает номенклатуры дел подразделения текущего пользователя.
     */
    @GetMapping({"/nomenclatures", "/form/nomenclatures"})
    @Transactional(readOnly = true)
    public ResponseEntity<?> getNomenclaturesForForm(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader) {
        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        Long deptId = user.getDepartment() != null
                ? user.getDepartment().getDepartmentId() : null;

        List<Map<String, Object>> result = nomenclatureCaseRepository.findAll().stream()
                .filter(c -> c.getNomenclature() != null
                        && c.getNomenclature().getDepartment() != null
                        && (deptId == null
                        || c.getNomenclature().getDepartment().getDepartmentId().equals(deptId)))
                .sorted(Comparator.comparing((NomenclatureCase c) ->
                        c.getCaseCode() == null ? "" : c.getCaseCode()))
                .map(c -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("nomenclatureId", c.getNomenclature().getNomenclatureId());
                    m.put("caseCode", c.getCaseCode());
                    m.put("title", c.getTitle());
                    return m;
                })
                .collect(Collectors.toList());

        return ResponseEntity.ok(result);
    }

    /**
     * GET /api/documents/form-data
     * GET /api/documents/form
     * Комбинированный эндпоинт: отдаёт сразу категории, типы и номенклатуры.
     * Используется, если фронтенд запрашивает все справочники одним запросом.
     */
    @GetMapping({"/form-data", "/form"})
    @Transactional(readOnly = true)
    public ResponseEntity<?> getFormData(
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authHeader) {
        Long userId = extractUserId(authHeader);
        User user = userRepository.findById(userId).orElseThrow();
        Long deptId = user.getDepartment() != null
                ? user.getDepartment().getDepartmentId() : null;

        Map<String, Object> result = new LinkedHashMap<>();

        result.put("categories", docCategoryRepository.findAll().stream()
                .filter(c -> c.getIsActive() == null || Boolean.TRUE.equals(c.getIsActive()))
                .sorted(Comparator.comparing((DocCategory c) ->
                        c.getName() == null ? "" : c.getName()))
                .map(c -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("categoryId", c.getCategoryId());
                    m.put("code", c.getCode());
                    m.put("name", c.getName());
                    return m;
                })
                .collect(Collectors.toList()));

        result.put("types", docTypeRepository.findAll().stream()
                .filter(t -> t.getIsActive() == null || Boolean.TRUE.equals(t.getIsActive()))
                .sorted(Comparator.comparing((DocType t) ->
                        t.getName() == null ? "" : t.getName()))
                .map(t -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("documentTypeId", t.getDocumentTypeId());
                    m.put("code", t.getCode());
                    m.put("name", t.getName());
                    m.put("categoryId", t.getCategory() != null
                            ? t.getCategory().getCategoryId() : null);
                    return m;
                })
                .collect(Collectors.toList()));

        result.put("nomenclatures", nomenclatureCaseRepository.findAll().stream()
                .filter(c -> c.getNomenclature() != null
                        && c.getNomenclature().getDepartment() != null
                        && (deptId == null
                        || c.getNomenclature().getDepartment().getDepartmentId().equals(deptId)))
                .sorted(Comparator.comparing((NomenclatureCase c) ->
                        c.getCaseCode() == null ? "" : c.getCaseCode()))
                .map(c -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("nomenclatureId", c.getNomenclature().getNomenclatureId());
                    m.put("caseCode", c.getCaseCode());
                    m.put("title", c.getTitle());
                    return m;
                })
                .collect(Collectors.toList()));

        result.put("departmentId", deptId);
        return ResponseEntity.ok(result);
    }


    private Long extractUserId(String authHeader) {
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            throw new IllegalArgumentException("Нет Bearer-токена");
        }
        return JwtUtil.extractUserId(authHeader.substring(7));
    }

    private static Long asLong(Object o) {
        if (o == null) return null;
        if (o instanceof Number n) return n.longValue();
        String s = o.toString().trim();
        if (s.isEmpty()) return null;
        try {
            return Long.parseLong(s);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Некорректный числовой идентификатор: " + s);
        }
    }

    private static String buildShortName(User u) {
        if (u == null) return "—";
        String first = u.getFirstName() != null ? u.getFirstName() : "";
        String middle = u.getMiddleName() != null && !u.getMiddleName().isBlank()
                ? " " + u.getMiddleName().charAt(0) + "." : "";
        String firstInitial = first.isEmpty() ? "" : " " + first.charAt(0) + ".";
        return (u.getLastName() == null ? "" : u.getLastName()) + firstInitial + middle;
    }

    private boolean isUserInRoute(Long userId, Long docId) {
        return docRouteRepository.findByDocumentDocumentIdOrderByStepNumberAsc(docId)
                .stream().anyMatch(r -> r.getAssignedUser().getUserId().equals(userId));
    }

    private boolean hasAccessToDocument(User user, Document doc) {
        boolean isAdmin = "ADMIN".equals(user.getBaseRole().getCode());
        boolean isAuthor = doc.getAuthor() != null && doc.getAuthor().getUserId().equals(user.getUserId());
        boolean isInRoute = isUserInRoute(user.getUserId(), doc.getDocumentId());
        boolean sameDept = doc.getDepartment() != null
                && user.getDepartment() != null
                && doc.getDepartment().getDepartmentId()
                .equals(user.getDepartment().getDepartmentId());
        return isAdmin || isAuthor || isInRoute || sameDept;
    }

    private boolean computeCanEdit(User user, Document doc) {
        if (!EDITABLE_DOC_STATUSES.contains(doc.getStatus())) return false;
        boolean isAuthor = doc.getAuthor() != null
                && doc.getAuthor().getUserId().equals(user.getUserId());
        boolean isAdmin = user.getBaseRole() != null
                && "ADMIN".equals(user.getBaseRole().getCode());
        return isAuthor || isAdmin;
    }

    private boolean computeCanRegister(User user, Document doc, List<DocRoute> routes) {
        if (doc.getRegistrationNumber() != null) return false;
        if (!"IN_PROGRESS".equals(doc.getStatus()) && !"DRAFT".equals(doc.getStatus())) return false;
        if (!hasPermission(user, "REGISTER", doc)) return false;

        if ("DRAFT".equals(doc.getStatus())) {
            return true;
        }

        boolean approveDone = routes.stream()
                .anyMatch(r -> "APPROVE".equals(r.getAction().getCode())
                        && "COMPLETED".equals(r.getStatus()));
        boolean signDone = routes.stream()
                .anyMatch(r -> "SIGN".equals(r.getAction().getCode())
                        && "COMPLETED".equals(r.getStatus()));
        if (!approveDone || !signDone) return false;

        DocRoute registerRoute = routes.stream()
                .filter(r -> "REGISTER".equals(r.getAction().getCode()))
                .filter(r -> NON_TERMINAL_ROUTE_STATUSES.contains(r.getStatus()))
                .findFirst().orElse(null);

        if (registerRoute == null) return true;
        boolean isAdmin = "ADMIN".equals(user.getBaseRole().getCode());
        return isAdmin || registerRoute.getAssignedUser().getUserId().equals(user.getUserId());
    }

    private NomenclatureCase resolveNomenclatureCase(Object rawId) {
        Long id = asLong(rawId);
        if (id == null) return null;
        Optional<NomenclatureCase> byCase = nomenclatureCaseRepository.findById(id);
        if (byCase.isPresent()) return byCase.get();
        return nomenclatureCaseRepository.findAll().stream()
                .filter(c -> c.getNomenclature() != null
                        && id.equals(c.getNomenclature().getNomenclatureId()))
                .findFirst()
                .orElse(null);
    }

    private boolean hasPermission(User user, String actionCode, Document doc) {
        if (user == null || user.getBaseRole() == null || actionCode == null) return false;
        if ("ADMIN".equals(user.getBaseRole().getCode())) return true;

        String permCode = switch (actionCode) {
            case "APPROVE"  -> "APPROVE_DOCUMENT";
            case "SIGN"     -> "SIGN_DOCUMENT";
            case "REGISTER" -> "REGISTER_DOCUMENT";
            case "REVIEW"   -> "REVIEW_DOCUMENT";
            case "EXECUTE"  -> "EXECUTE_DOCUMENT";
            case "REDIRECT" -> "REDIRECT_DOCUMENT";
            case "READ"     -> "VIEW_DOCUMENT";
            case "REJECT"   -> "VIEW_DOCUMENT";
            default         -> "VIEW_DOCUMENT";
        };

        Permission permission = permissionRepository.findByCode(permCode).orElse(null);
        if (permission == null) {
            return "READ".equals(actionCode) || "REJECT".equals(actionCode);
        }

        Long permId = permission.getPermissionId();
        Long typeId = doc.getDocumentType() != null ? doc.getDocumentType().getDocumentTypeId() : null;
        Long catId  = doc.getCategory() != null ? doc.getCategory().getCategoryId() : null;
        Long deptId = doc.getDepartment() != null ? doc.getDepartment().getDepartmentId() : null;
        Long sectorId = doc.getSector() != null ? doc.getSector().getSectorId() : null;

        boolean hasUserPerm = userPermissionRepository.findByUserUserId(user.getUserId()).stream().anyMatch(p ->
                p.getPermission() != null && p.getPermission().getPermissionId().equals(permId)
                        && Boolean.TRUE.equals(p.getIsAllowed())
                        && (p.getDocumentType() == null || p.getDocumentType().getDocumentTypeId().equals(typeId))
                        && (p.getCategory() == null || (catId != null && p.getCategory().getCategoryId().equals(catId)))
                        && (p.getDepartment() == null || (deptId != null && p.getDepartment().getDepartmentId().equals(deptId)))
                        && (p.getSector() == null || (sectorId != null && p.getSector().getSectorId().equals(sectorId)))
                        && (p.getExpiresAt() == null || p.getExpiresAt().isAfter(LocalDateTime.now()))
        );
        if (hasUserPerm) return true;

        if (user.getPosition() == null) return false;
        return posPermissionRepository.findByPositionPositionIdAndIsAllowedTrue(
                user.getPosition().getPositionId()).stream().anyMatch(p ->
                p.getPermission() != null && p.getPermission().getPermissionId().equals(permId)
                        && (p.getDocumentType() == null || p.getDocumentType().getDocumentTypeId().equals(typeId))
                        && (p.getCategory() == null || (catId != null && p.getCategory().getCategoryId().equals(catId)))
                        && (p.getDepartment() == null || (deptId != null && p.getDepartment().getDepartmentId().equals(deptId)))
                        && (p.getSector() == null || (sectorId != null && p.getSector().getSectorId().equals(sectorId)))
        );
    }

    private void logHistory(Document doc, User user, String actionCode, String comment) {
        DocAction action = docActionRepository.findByCode(actionCode).orElseGet(() -> {
            DocAction a = new DocAction();
            a.setCode(actionCode);
            a.setName(actionCode);
            return docActionRepository.save(a);
        });
        DocHistory history = new DocHistory();
        history.setDocument(doc);
        history.setUser(user);
        history.setAction(action);
        history.setComment(comment);
        history.setCreatedAt(LocalDateTime.now());
        docHistoryRepository.save(history);
    }
}