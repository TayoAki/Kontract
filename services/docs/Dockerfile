# Kontract's document service. Builds the PdfCraft and WordCraft command-line
# tools from source at pinned commits, adds the OCR models (checked against
# their published SHA-256), then runs server.mjs. See README.md.

FROM rust:1.97-trixie AS build
ARG PDFCRAFT_REV=d1a2e37bac8975d52501f4c6611a8eb396df5776
ARG WORDCRAFT_REV=56d7f3a0947cefc53e4d79c080929b76865f1523
ENV CARGO_NET_GIT_FETCH_WITH_CLI=true CARGO_TERM_COLOR=never
WORKDIR /src

RUN git init -q pdfcraft && git -C pdfcraft fetch -q --depth 1 https://github.com/storytold/pdfcraft "$PDFCRAFT_REV" \
 && git -C pdfcraft checkout -q FETCH_HEAD
RUN cd pdfcraft && cargo build --release --locked -p pdfcraft-cli --no-default-features

RUN git init -q wordcraft && git -C wordcraft fetch -q --depth 1 https://github.com/storytold/wordcraft "$WORDCRAFT_REV" \
 && git -C wordcraft checkout -q FETCH_HEAD
RUN cd wordcraft && cargo build --release --locked -p wordcraft-cli

# Ocrs text detection and recognition models (Robert Knight, CC-BY-SA-4.0),
# the same files and hashes PdfCraft's ATTRIBUTION.toml lists.
RUN mkdir -p /out/models \
 && curl -fsSL -o /out/models/text-detection.onnx https://ocrs-models.s3-accelerate.amazonaws.com/text-detection.onnx \
 && curl -fsSL -o /out/models/text-recognition.onnx https://ocrs-models.s3-accelerate.amazonaws.com/text-recognition.onnx \
 && printf '%s  %s\n' \
      a917b23dbd9524b465df7e922641b3ff2981623df4ded5a0234004ef2fee7cfe /out/models/text-detection.onnx \
      86c145c2edb96c8caed5b1ebb8f44d706408922211451c309c625157dd6061c5 /out/models/text-recognition.onnx \
    | sha256sum -c -

FROM node:22-trixie-slim
# Fonts for Word-to-PDF: Carlito and Caladea match Calibri and Cambria's
# metrics, Liberation matches Arial, Times New Roman and Courier New.
RUN apt-get update \
 && apt-get install -y --no-install-recommends fonts-crosextra-carlito fonts-crosextra-caladea fonts-liberation fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/pdfcraft/target/release/pdfcraft-cli /src/wordcraft/target/release/wordcraft-cli /opt/docs/bin/
# PdfCraft looks for its OCR models in a models folder next to the program.
COPY --from=build /out/models /opt/docs/bin/models
COPY server.mjs README.md /opt/docs/
ENV NODE_ENV=production PORT=8080 PDFCRAFT_CLI=/opt/docs/bin/pdfcraft-cli WORDCRAFT_CLI=/opt/docs/bin/wordcraft-cli
USER node
EXPOSE 8080
CMD ["node", "/opt/docs/server.mjs"]
