import { ChangeDetectionStrategy, Component, OnDestroy } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { FormsModule } from '@angular/forms';
import { Html5Qrcode } from 'html5-qrcode';
import { ButtonComponent } from 'src/app/shared/components/button/button.component';
import { api } from 'src/app/shared/api/api';
import { MyFinance } from 'src/app/core/utils/my-finance.util';

export interface NfceImportItemDto {
  code: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
}

export interface NfceImportResultDto {
  state: string;
  accessKey: string;
  issuerName: string;
  issuedAt: string | null;
  totalValue: number;
  discountValue: number;
  items: NfceImportItemDto[];
}

@Component({
  selector: 'app-import-nfce-modal',
  templateUrl: './import-nfce-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ButtonComponent, FormsModule],
})
export class ImportNfceModalComponent extends MyFinance implements OnDestroy {
  constructor(private dialog: DialogRef<NfceImportResultDto | null>) {
    super();
  }

  qrCodeOrUrl = '';
  isLoading = false;
  isScanningCamera = false;
  errorMessage = '';
  private scanner: Html5Qrcode | null = null;
  private readonly readerElementId = 'nfce-qr-reader';

  async toggleCamera(): Promise<void> {
    if (this.isScanningCamera) {
      await this.stopCamera();
      return;
    }

    this.errorMessage = '';
    this.isScanningCamera = true;
    this.cdr.markForCheck();

    try {
      this.scanner = new Html5Qrcode(this.readerElementId);
      await this.scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const size = Math.max(160, Math.floor(minEdge * 0.72));
            return { width: size, height: size };
          },
        },
        async (decodedText) => {
          this.qrCodeOrUrl = decodedText;
          await this.stopCamera();
          await this.importNfce();
        },
        () => {}
      );
    } catch {
      this.isScanningCamera = false;
      this.errorMessage = 'Não foi possível acessar a câmera. Verifique as permissões do navegador ou cole a URL/chave manualmente.';
      this.cdr.markForCheck();
    }
  }

  async onQrImageSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    this.errorMessage = '';
    await this.stopCamera();

    try {
      const fileScanner = new Html5Qrcode(this.readerElementId);
      const decodedText = await fileScanner.scanFile(file, false);
      fileScanner.clear();
      this.qrCodeOrUrl = decodedText;
      this.cdr.markForCheck();
      await this.importNfce();
    } catch {
      this.errorMessage = 'Não foi possível identificar um QR Code válido nesta imagem.';
      this.cdr.markForCheck();
    }
  }

  async importNfce(): Promise<void> {
    const payload = this.qrCodeOrUrl.trim();
    if (!payload || this.isLoading) return;

    this.errorMessage = '';
    this.isLoading = true;
    this.cdr.markForCheck();

    try {
      const { data } = await api.post('/operations/import-nfce', {
        qrCodeOrUrl: payload,
        state: 'BA',
      });

      const result: NfceImportResultDto | undefined = data?.data;
      if (!result || !Array.isArray(result.items) || result.items.length === 0) {
        this.errorMessage = data?.message || 'Nenhum item retornado pela nota fiscal.';
        return;
      }

      this.toastSuccess(`${result.items.length} item(ns) importado(s) da NF!`);
      this.dialog.close(result);
    } catch (error: any) {
      this.errorMessage =
        error?.response?.data?.message ||
        'Não foi possível importar os dados da NF. Verifique a URL/chave informada.';
    } finally {
      this.isLoading = false;
      this.cdr.markForCheck();
    }
  }

  async stopCamera(): Promise<void> {
    if (this.scanner) {
      try {
        if (this.scanner.isScanning) {
          await this.scanner.stop();
        }
        this.scanner.clear();
      } catch {
        // Ignore cleanup errors when modal closes
      }
      this.scanner = null;
    }
    this.isScanningCamera = false;
    this.cdr.markForCheck();
  }

  async close(): Promise<void> {
    await this.stopCamera();
    this.dialog.close(null);
  }

  ngOnDestroy(): void {
    void this.stopCamera();
  }
}
