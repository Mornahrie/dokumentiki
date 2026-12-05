package com.example.kursach.repository;

import com.example.kursach.entity.Favorite;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface FavoriteRepository extends JpaRepository<Favorite, Long> {

    List<Favorite> findByUserUserIdOrderByCreatedAtDesc(Long userId);

    List<Favorite> findByUserUserIdAndDocumentIsNotNull(Long userId);

    List<Favorite> findByUserUserIdAndRouteIsNotNull(Long userId);

    Optional<Favorite> findByUserUserIdAndDocumentDocumentId(Long userId, Long documentId);

    Optional<Favorite> findByUserUserIdAndRouteRouteId(Long userId, Long routeId);

    boolean existsByUserUserIdAndDocumentDocumentId(Long userId, Long documentId);

    boolean existsByUserUserIdAndRouteRouteId(Long userId, Long routeId);

    void deleteByDocumentDocumentId(Long documentId);

    void deleteByRouteRouteId(Long routeId);
}