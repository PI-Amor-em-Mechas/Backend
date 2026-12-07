package br.com.amorEmMechas_Formulario.api.para.formulario.security;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Utilitário de criptografia AES-256-GCM para proteção de dados médicos em repouso (PHI at rest).
 * Conforme HL7 Security: dados sensíveis de saúde devem ser criptografados tanto em trânsito (TLS)
 * quanto em repouso (AES-256).
 *
 * Uso: criptografar campos sensíveis antes de persistir no banco (ex: laudos, diagnósticos).
 */
@Component
public class PhiEncryptionUtil {

    private static final String ALGORITHM = "AES/GCM/NoPadding";
    private static final int GCM_TAG_LENGTH = 128;
    private static final int IV_LENGTH = 12;
    /** Marca os arquivos cifrados, para diferenciar dos salvos antes da criptografia. */
    private static final byte[] CABECALHO_ARQUIVO = "AEM1".getBytes(StandardCharsets.US_ASCII);

    @Value("${hl7.security.encryption.key}")
    private String encryptionKey;

    private SecretKey getKey() {
        byte[] keyBytes = Base64.getDecoder().decode(encryptionKey);
        return new SecretKeySpec(keyBytes, "AES");
    }

    /**
     * Criptografa dados sensíveis usando AES-256-GCM.
     * O IV é gerado aleatoriamente e prepended ao ciphertext.
     */
    public String encrypt(String plainText) {
        if (plainText == null || plainText.isEmpty()) return plainText;

        try {
            SecureRandom random = new SecureRandom();
            byte[] iv = new byte[IV_LENGTH];
            random.nextBytes(iv);

            Cipher cipher = Cipher.getInstance(ALGORITHM);
            GCMParameterSpec spec = new GCMParameterSpec(GCM_TAG_LENGTH, iv);
            cipher.init(Cipher.ENCRYPT_MODE, getKey(), spec);

            byte[] encrypted = cipher.doFinal(plainText.getBytes(StandardCharsets.UTF_8));

            // IV + ciphertext concatenados
            byte[] result = new byte[IV_LENGTH + encrypted.length];
            System.arraycopy(iv, 0, result, 0, IV_LENGTH);
            System.arraycopy(encrypted, 0, result, IV_LENGTH, encrypted.length);

            return Base64.getEncoder().encodeToString(result);
        } catch (Exception e) {
            throw new RuntimeException("Erro ao criptografar dados médicos", e);
        }
    }

    /**
     * Criptografa o conteudo de um arquivo. Formato: cabecalho + IV + conteudo cifrado.
     */
    public byte[] encryptBytes(byte[] conteudo) {
        try {
            byte[] iv = new byte[IV_LENGTH];
            new SecureRandom().nextBytes(iv);

            Cipher cipher = Cipher.getInstance(ALGORITHM);
            cipher.init(Cipher.ENCRYPT_MODE, getKey(), new GCMParameterSpec(GCM_TAG_LENGTH, iv));
            byte[] cifrado = cipher.doFinal(conteudo);

            byte[] resultado = Arrays.copyOf(CABECALHO_ARQUIVO,
                    CABECALHO_ARQUIVO.length + IV_LENGTH + cifrado.length);
            System.arraycopy(iv, 0, resultado, CABECALHO_ARQUIVO.length, IV_LENGTH);
            System.arraycopy(cifrado, 0, resultado, CABECALHO_ARQUIVO.length + IV_LENGTH, cifrado.length);
            return resultado;
        } catch (Exception e) {
            throw new RuntimeException("Erro ao criptografar arquivo", e);
        }
    }

    /**
     * Descriptografa o conteudo de um arquivo. Arquivos sem o cabecalho sao anteriores
     * a criptografia e voltam como estao.
     */
    public byte[] decryptBytes(byte[] armazenado) {
        int inicio = CABECALHO_ARQUIVO.length;
        if (armazenado.length < inicio
                || !Arrays.equals(armazenado, 0, inicio, CABECALHO_ARQUIVO, 0, inicio)) {
            return armazenado;
        }
        try {
            Cipher cipher = Cipher.getInstance(ALGORITHM);
            cipher.init(Cipher.DECRYPT_MODE, getKey(),
                    new GCMParameterSpec(GCM_TAG_LENGTH, armazenado, inicio, IV_LENGTH));
            return cipher.doFinal(armazenado, inicio + IV_LENGTH, armazenado.length - inicio - IV_LENGTH);
        } catch (Exception e) {
            throw new RuntimeException("Erro ao descriptografar arquivo", e);
        }
    }

    /**
     * Descriptografa dados sensíveis previamente criptografados.
     */
    public String decrypt(String encryptedText) {
        if (encryptedText == null || encryptedText.isEmpty()) return encryptedText;

        try {
            byte[] decoded = Base64.getDecoder().decode(encryptedText);

            byte[] iv = new byte[IV_LENGTH];
            System.arraycopy(decoded, 0, iv, 0, IV_LENGTH);

            byte[] cipherText = new byte[decoded.length - IV_LENGTH];
            System.arraycopy(decoded, IV_LENGTH, cipherText, 0, cipherText.length);

            Cipher cipher = Cipher.getInstance(ALGORITHM);
            GCMParameterSpec spec = new GCMParameterSpec(GCM_TAG_LENGTH, iv);
            cipher.init(Cipher.DECRYPT_MODE, getKey(), spec);

            byte[] decrypted = cipher.doFinal(cipherText);
            return new String(decrypted, StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new RuntimeException("Erro ao descriptografar dados médicos", e);
        }
    }

    public String decryptIfEncrypted(String value) {
        if (value == null || value.isEmpty()) return value;
        try {
            byte[] decoded = Base64.getDecoder().decode(value);
            if (decoded.length < IV_LENGTH + (GCM_TAG_LENGTH / 8)) return value;
            return decrypt(value);
        } catch (IllegalArgumentException exception) {
            return value;
        }
    }
}
