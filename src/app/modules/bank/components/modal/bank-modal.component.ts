import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Inject, OnInit } from '@angular/core';
import { ButtonComponent } from 'src/app/shared/components/button/button.component';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { api } from 'src/app/shared/api/api';
import { MyFinance } from 'src/app/core/utils/my-finance.util';

@Component({
  selector: 'app-bank-modal',
  templateUrl: './bank-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ButtonComponent, FormsModule, ReactiveFormsModule],
})
export class BankModalComponent extends MyFinance implements OnInit {

  constructor(
    private dialog: DialogRef,
    @Inject(DIALOG_DATA) public dialogData: { id: string },
  ) {
    super();
  }

  form!: FormGroup;
  bank: any = {};
  typeBanks: any[] = [];
  isLoading = false;

  get isEdit() {
    return !!this.dialogData?.id;
  }

  get isCustom(): boolean {
    return this.form?.value?.code === '__custom__';
  }

  async ngOnInit(): Promise<void> {
    this.form = this.formBuilder.group({
      code: ['', [Validators.required]],
      customName: [''],
    });

    await this.getTypeBanks();
    if (this.dialogData?.id) {
      await this.getById(this.dialogData.id);
    }
  }

  async getById(id: string) {
    try {
      const { data } = await api.get(`/banks/${id}`);
      this.bank = data.data;
      const inCatalog = this.typeBanks.some((x: any) => x.code === this.bank?.code);
      if (inCatalog || !this.bank?.code) {
        this.form.patchValue({ ...this.bank });
      } else {
        this.form.patchValue({
          code: '__custom__',
          customName: this.bank?.name || '',
        });
      }
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  async getTypeBanks() {
    try {
      const { data } = await api.get(`/generic-tables/select?deleted=false&table=types-banks`);
      this.typeBanks = data.data;
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  private buildPayload(): { code: string; name: string } | null {
    const rawCode = this.form.value.code;
    if (rawCode === '__custom__') {
      const customName = String(this.form.value.customName || '').trim();
      if (!customName) {
        this.toastWarning('Informe o nome do banco ou corretora.');
        return null;
      }
      const slug = customName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      return {
        code: slug ? `custom-${slug}` : `custom-${Date.now()}`,
        name: customName,
      };
    }

    if (!rawCode) {
      this.toastWarning('Selecione um banco ou corretora.');
      return null;
    }

    const typeBank = this.typeBanks.find((x: any) => x.code == rawCode);
    return {
      code: rawCode,
      name: typeBank?.name || this.bank?.name || '',
    };
  }

  async create() {
    if (this.isLoading) return;
    const body = this.buildPayload();
    if (!body) return;

    this.isLoading = true;
    try {
      await api.post('/banks', body);
      this.dialog.close(true);
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isLoading = false;
      this.cdr.markForCheck();
    }
  }

  async update() {
    if (this.isLoading) return;
    const body = this.buildPayload();
    if (!body) return;

    this.isLoading = true;
    try {
      await api.put('/banks', { ...body, id: this.dialogData.id });
      this.dialog.close(true);
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isLoading = false;
      this.cdr.markForCheck();
    }
  }

  close() {
    this.dialog.close(false);
  }
}
