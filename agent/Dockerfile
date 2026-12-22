# Contexto mínimo com apenas o binário estático e as raízes TLS da organização.
FROM scratch
COPY --chmod=0444 ca-certificates.crt /ca-certificates.crt
ENV SSL_CERT_FILE=/ca-certificates.crt
COPY --chmod=0555 nexo-agent /usr/local/bin/nexo-agent
WORKDIR /var/lib/nexo-agent
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/nexo-agent"]
CMD ["run"]
