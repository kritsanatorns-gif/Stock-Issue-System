using System.Data;
using System.Globalization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using StockIssueSystem.Api.Data;
using StockIssueSystem.Api.Hubs;
using StockIssueSystem.Api.Models;
using StockIssueSystem.Api.Models.DTOs;
using StockIssueSystem.Api.Services;

namespace StockIssueSystem.Api.Controllers;

[ApiController]
[Route("api/requisitions")]
public sealed class RequisitionsController(
    AppDbContext dbContext,
    FifoCostService fifoCostService,
    IHubContext<NotificationHub> notificationHub) : ControllerBase
{
    private const string RequisitionDocType = "REQUISITION";
    private const string IssueDocType = "ISSUE";
    private const string MainLocationId = "MAIN";
    private const int MaxItemsPerRequisition = 15;

    [HttpGet]
    public async Task<IActionResult> GetRequisitions([FromQuery] string? status, [FromQuery] string? department, [FromQuery] string? unitRef)
    {
        var query = dbContext.StockHeaders
            .AsNoTracking()
            .Include(header => header.Details)
            .Where(header => header.DocType == RequisitionDocType);

        if (string.Equals(status, "pending", StringComparison.OrdinalIgnoreCase))
        {
            query = query.Where(header =>
                header.Status == RequisitionStatuses.Pending
                || header.Status == RequisitionStatuses.AwaitingApproval
                || header.Status == RequisitionStatuses.Backlog);
        }

        if (!string.IsNullOrWhiteSpace(department))
        {
            var requestedDepartment = department.Trim();
            // StockHeader.Division เก็บข้อมูลแผนกของผู้ขอเบิก
            query = query.Where(header => header.Division == requestedDepartment);
        }

        if (!string.IsNullOrWhiteSpace(unitRef))
        {
            var requestedUnitRef = unitRef.Trim();
            query = query.Where(header => header.UnitRef == requestedUnitRef);
        }

        var reports = await query
            .OrderByDescending(header => header.IsUrgent)
            .ThenByDescending(header => header.TransactionDate)
            .ThenByDescending(header => header.HeaderId)
            .ToListAsync();

        var employeeIds = reports
            .Select(header => int.TryParse(header.EmployeeId, out var employeeId) ? employeeId : 0)
            .Where(employeeId => employeeId > 0)
            .Distinct()
            .ToList();
        var employees = await dbContext.Employees
            .AsNoTracking()
            .Where(employee => employeeIds.Contains(employee.EmployeeId))
            .ToDictionaryAsync(employee => employee.EmployeeId);
        var productIds = reports
            .SelectMany(header => header.Details.Select(detail => detail.ProductId))
            .Distinct()
            .ToList();
        var balances = await dbContext.StockBalances
            .AsNoTracking()
            .Where(balance => productIds.Contains(balance.ProductId) && balance.LocationId == MainLocationId)
            .ToDictionaryAsync(balance => balance.ProductId);

        return Ok(reports.Select(header => ToRequisitionDto(header, employees, balances)));
    }

    [HttpGet("notification-summary")]
    public async Task<IActionResult> GetNotificationSummary([FromQuery] string? unitRef, [FromQuery] string? department, [FromQuery] bool allUnits = false)
    {
        if (!allUnits && string.IsNullOrWhiteSpace(unitRef)) return Ok(Array.Empty<object>());
        var query = dbContext.StockHeaders.AsNoTracking()
            .Where(h => h.DocType == RequisitionDocType);
        if (!allUnits)
            query = query.Where(h => h.UnitRef == unitRef!.Trim());
        if (!string.IsNullOrWhiteSpace(department))
            query = query.Where(h => h.Division == department.Trim());
        var headers = await query.OrderByDescending(h => h.HeaderId).ToListAsync(HttpContext.RequestAborted);
        var ids = headers.Select(h => int.TryParse(h.EmployeeId, out var id) ? id : 0).Distinct().ToList();
        var names = await dbContext.Employees.AsNoTracking().Where(e => ids.Contains(e.EmployeeId))
            .ToDictionaryAsync(e => e.EmployeeId, e => e.EmployeeName, HttpContext.RequestAborted);
        return Ok(headers.Select(h => {
            var id = int.TryParse(h.EmployeeId, out var parsed) ? parsed : 0;
            names.TryGetValue(id, out var name);
            var requester = GetRequisitionRequester(h) ?? name ?? h.EmployeeId;
            return new { h.HeaderId, h.RequestNo, h.UnitRef, EmployeeId = id,
                EmployeeName = requester, RequesterName = requester,
                Department = GetRequisitionDepartment(h), StatusId = h.Status };
        }));
    }

    [HttpGet("{headerId:int}")]
    public async Task<IActionResult> GetRequisition(int headerId)
    {
        var report = await dbContext.StockHeaders
            .AsNoTracking()
            .Include(header => header.Details)
            .FirstOrDefaultAsync(header => header.HeaderId == headerId && header.DocType == RequisitionDocType);

        if (report is null)
        {
            return NotFound("Requisition not found.");
        }

        var employeeId = int.TryParse(report.EmployeeId, out var parsedEmployeeId) ? parsedEmployeeId : 0;
        var employees = await dbContext.Employees
            .AsNoTracking()
            .Where(employee => employee.EmployeeId == employeeId)
            .ToDictionaryAsync(employee => employee.EmployeeId);
        var productIds = report.Details.Select(detail => detail.ProductId).Distinct().ToList();
        var balances = await dbContext.StockBalances
            .AsNoTracking()
            .Where(balance => productIds.Contains(balance.ProductId) && balance.LocationId == MainLocationId)
            .ToDictionaryAsync(balance => balance.ProductId);

        return Ok(ToRequisitionDto(report, employees, balances));
    }

    [HttpPost]
    public async Task<IActionResult> CreateRequisition(CreateRequisitionDto request)
    {
        var validationError = await ValidateRequisition(request);

        if (validationError is not null)
        {
            return BadRequest(validationError);
        }

        var products = await GetProducts(request.Items);
        var requester = GetRequesterKey(request);
        var unitRef = request.UnitRef.Trim();
        var canChooseHousekeeping = request.Department.Trim().Equals("PN", StringComparison.OrdinalIgnoreCase)
            && request.Division.Trim().Equals("PP", StringComparison.OrdinalIgnoreCase)
            && (unitRef.Equals("IMA", StringComparison.OrdinalIgnoreCase) || unitRef.Equals("IMB", StringComparison.OrdinalIgnoreCase));
        if (canChooseHousekeeping && request.IsHousekeeping is null)
            return BadRequest("กรุณาเลือกงานปกติหรืองานบ้านก่อนส่งคำขอ");
        if (request.IsHousekeeping == true && !canChooseHousekeeping)
            return BadRequest("งานบ้านใช้ได้เฉพาะฝ่าย PN แผนก PP หน่วยงาน IMA หรือ IMB");
        var unitName = await GetUnitName(unitRef) ?? request.UnitName.Trim();
        var header = new StockHeader
        {
            CreateBy = requester,
            CreateDate = DateTime.Now,
            Department = request.Department.Trim(),
            Division = request.Division.Trim(),
            UnitRef = unitRef,
            UnitName = unitName,
            DocType = RequisitionDocType,
            EmployeeId = requester,
            IsUrgent = request.IsUrgent,
            IsHousekeeping = request.IsHousekeeping ?? false,
            Remark = BuildRemark(request.Department, request.Remark, request.RequesterName),
            RequesterName = request.RequesterName.Trim(),
            Status = RequisitionStatuses.AwaitingApproval,
            TransactionDate = DateTime.Now,
            UrgentRemark = request.IsUrgent ? request.UrgentRemark.Trim() : string.Empty,
        };

        foreach (var item in request.Items)
        {
            var productId = item.Code.Trim();
            products.TryGetValue(productId, out var product);

            header.Details.Add(new StockDetail
            {
                Barcode = string.IsNullOrWhiteSpace(item.Barcode) ? product?.Barcode ?? string.Empty : item.Barcode.Trim(),
                Category = string.IsNullOrWhiteSpace(item.Category) ? product?.CategoryName ?? "General" : item.Category.Trim(),
                CostLot = string.Empty,
                ProductId = productId,
                ProductName = string.IsNullOrWhiteSpace(item.ProductName) ? product?.ProductName ?? productId : item.ProductName.Trim(),
                Qty = Convert.ToInt32(item.Quantity),
                Unit = string.IsNullOrWhiteSpace(item.Unit) ? product?.IssueUnit ?? string.Empty : item.Unit.Trim(),
            });
        }

        dbContext.StockHeaders.Add(header);
        await dbContext.SaveChangesAsync();
        var requestSequence = await GetDailyRequestSequence(header);
        header.RequestNo = FormatRequestNo(header, requestSequence);
        await dbContext.SaveChangesAsync();

        await notificationHub.Clients.Group(NotificationHub.UnitGroup(header.UnitRef)).SendAsync("RequisitionCreated", new
        {
            header.HeaderId,
            RequestNo = header.RequestNo,
            EmployeeId = request.EmployeeId,
            EmployeeName = header.RequesterName,
            Department = header.Department,
            Division = header.Division,
            UnitRef = header.UnitRef,
            UnitName = header.UnitName,
        });
        await notificationHub.Clients.Group(NotificationHub.ApprovalGroup).SendAsync("RequisitionCreated", new
        {
            header.HeaderId,
            RequestNo = header.RequestNo,
            EmployeeId = request.EmployeeId,
            EmployeeName = header.RequesterName,
            Department = header.Department,
            Division = header.Division,
            UnitRef = header.UnitRef,
            UnitName = header.UnitName,
        });
        await notificationHub.Clients.Group(NotificationHub.UnitGroup(header.UnitRef)).SendAsync("DepartmentRequisitionCreated", new
        {
            header.HeaderId,
            RequestNo = header.RequestNo,
            EmployeeId = request.EmployeeId,
            EmployeeName = header.RequesterName,
            UnitName = header.UnitName,
        });

        return CreatedAtAction(nameof(GetRequisition), new { headerId = header.HeaderId }, new
        {
            header.HeaderId,
            RequestNo = header.RequestNo,
            Status = RequisitionStatuses.GetName(header.Status),
        });
    }

    [HttpPost("{headerId:int}/accept")]
    [RequireStaffMenu(10)]
    public async Task<IActionResult> AcceptRequisition(int headerId, ApproveRequisitionDto request)
    {
        if (!await dbContext.Employees.AnyAsync(employee => employee.EmployeeId == request.EmployeeId && employee.Status == 1))
            return BadRequest("ไม่พบผู้อนุมัติที่ใช้งานอยู่");

        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        var requisition = await dbContext.StockHeaders.FirstOrDefaultAsync(header => header.HeaderId == headerId && header.DocType == RequisitionDocType);
        if (requisition is null) return NotFound("Requisition not found.");
        if (requisition.Status != RequisitionStatuses.AwaitingApproval)
            return Conflict("รายการนี้ไม่ได้อยู่ในสถานะรออนุมัติ กรุณารีเฟรชข้อมูล");

        requisition.Status = RequisitionStatuses.Pending;
        requisition.ApprovedAt = DateTime.Now;
        requisition.ApprovedBy = request.EmployeeId;
        await dbContext.SaveChangesAsync();
        await transaction.CommitAsync();
        await PublishRequesterStatusChanged(requisition);
        return Ok(new { requisition.HeaderId, requisition.ApprovedAt, StatusId = requisition.Status });
    }

    [HttpPost("{headerId:int}/approve")]
    [RequireStaffMenu(10)]
    public async Task<IActionResult> ApproveRequisition(int headerId, ApproveRequisitionDto request)
    {
        if (request.EmployeeId <= 0)
        {
            return BadRequest("Employee ID is required.");
        }

        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable);

        var requisition = await dbContext.StockHeaders
            .Include(header => header.Details)
            .FirstOrDefaultAsync(header => header.HeaderId == headerId && header.DocType == RequisitionDocType);

        if (requisition is null)
        {
            return NotFound("Requisition not found.");
        }

        if (requisition.Status != RequisitionStatuses.Pending && requisition.Status != RequisitionStatuses.Backlog)
        {
            return BadRequest("This request is not waiting for picking.");
        }

        if (request.Items.Count == 0)
        {
            return BadRequest("Issued quantities are required.");
        }

        var deniedItems = request.Items.Where(item => item.Denied).ToList();
        if (deniedItems.Any(item => string.IsNullOrWhiteSpace(item.Remark) || item.Remark.Trim().Length > 500))
            return BadRequest("กรุณาระบุเหตุผลที่ไม่อนุมัติของแต่ละรายการ ไม่เกิน 500 ตัวอักษร");
        if (requisition.Status == RequisitionStatuses.Backlog && deniedItems.Count > 0)
            return BadRequest("คำขอสถานะค้างไม่สามารถบันทึกไม่อนุมัติได้");
        if (request.Items.GroupBy(item => item.DetailId).Any(group => group.Count() > 1)
            || deniedItems.Any(item => item.Quantity != 0 || !requisition.Details.Any(detail => detail.DetailId == item.DetailId && RequisitionProgress.GetBacklogQty(detail) > 0)))
        {
            return BadRequest("Invalid or duplicated denied items.");
        }
        var issueQuantities = BuildIssueQuantities(request.Items.Where(item => !item.Denied).ToList());
        var itemRemarks = request.Items
            .GroupBy(item => item.DetailId)
            .ToDictionary(group => group.Key, group => group.Last().Remark?.Trim() ?? string.Empty);

        if (deniedItems.Count == 0 && (issueQuantities.Count == 0 || issueQuantities.Values.Sum() <= 0))
        {
            return BadRequest("At least one issued quantity is required.");
        }

        var quantityError = ValidateIssueQuantities(requisition.Details, issueQuantities);

        if (quantityError is not null)
        {
            return BadRequest(quantityError);
        }

        var stockError = await ValidateStockAvailability(issueQuantities);

        if (stockError is not null)
        {
            return BadRequest(stockError);
        }

        foreach (var item in deniedItems)
        {
            var detail = requisition.Details.Single(detail => detail.DetailId == item.DetailId);
            RequisitionProgress.RecordDenial(detail);
            detail.DenyRemark = item.Remark?.Trim() ?? string.Empty;
            detail.Remark = item.Remark?.Trim() ?? string.Empty;
        }

        if (issueQuantities.Values.Sum() <= 0)
        {
            RequisitionProgress.SyncStatus(requisition);
            await dbContext.SaveChangesAsync();
            await transaction.CommitAsync();
            await PublishRequesterStatusChanged(requisition);
            return Ok(new { requisition.HeaderId, Status = RequisitionStatuses.GetName(requisition.Status) });
        }

        var issueHeader = new StockHeader
        {
            CreateBy = request.EmployeeId.ToString(),
            CreateDate = DateTime.Now,
            Department = GetRequisitionDepartment(requisition),
            Division = requisition.Division,
            UnitRef = requisition.UnitRef,
            UnitName = requisition.UnitName,
            DocType = IssueDocType,
            EmployeeId = request.EmployeeId.ToString(),
            Remark = requisition.Division,
            SourceRequisitionId = requisition.HeaderId,
            IsHousekeeping = requisition.IsHousekeeping,
            Status = StockHeaderStatuses.Completed,
            TransactionDate = DateTime.Now,
        };

        foreach (var detail in requisition.Details)
        {
            var issuedQty = issueQuantities.GetValueOrDefault(detail.DetailId);

            if (issuedQty <= 0)
            {
                continue;
            }

            issueHeader.Details.Add(new StockDetail
            {
                Barcode = detail.Barcode,
                Category = detail.Category,
                CostLot = detail.CostLot,
                ProductId = detail.ProductId,
                ProductName = detail.ProductName,
                Qty = issuedQty,
                Remark = itemRemarks.GetValueOrDefault(detail.DetailId, string.Empty),
                SourceRequisitionDetailId = detail.DetailId,
                Unit = detail.Unit,
            });

            detail.Remark = itemRemarks.GetValueOrDefault(detail.DetailId, detail.Remark);
            RequisitionProgress.RecordIssue(detail, issuedQty);
        }

        var fifoValidationError = await fifoCostService.ValidateAvailabilityAsync(
            issueHeader.Details.Select(detail => new FifoIssueLine(detail, detail.Qty)));

        if (fifoValidationError is not null)
        {
            return Conflict(fifoValidationError);
        }

        dbContext.StockHeaders.Add(issueHeader);
        await UpdateStockBalances(issueHeader.Details);

        RequisitionProgress.SyncStatus(requisition);
        await dbContext.SaveChangesAsync();
        var fifoError = await fifoCostService.AllocateAsync(
            issueHeader.Details.Select(detail => new FifoIssueLine(detail, detail.Qty)));

        if (fifoError is not null)
        {
            return Conflict(fifoError);
        }

        await dbContext.SaveChangesAsync();
        await transaction.CommitAsync();
        await PublishRequesterStatusChanged(requisition);

        return Ok(new
        {
            requisition.HeaderId,
            IssueHeaderId = issueHeader.HeaderId,
            Status = RequisitionStatuses.GetName(requisition.Status),
        });
    }

    [HttpPost("{headerId:int}/reject")]
    [RequireStaffMenu(10)]
    public async Task<IActionResult> RejectRequisition(int headerId, RejectRequisitionDto request)
    {
        return await KeepRequisitionBacklog(headerId, request);
    }

    [HttpPost("{headerId:int}/backlog")]
    [RequireStaffMenu(10)]
    public async Task<IActionResult> KeepRequisitionBacklog(int headerId, RejectRequisitionDto request)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        if (request.EmployeeId <= 0)
        {
            return BadRequest("Employee ID is required.");
        }

        var requisition = await dbContext.StockHeaders
            .FirstOrDefaultAsync(header => header.HeaderId == headerId && header.DocType == RequisitionDocType);

        if (requisition is null)
        {
            return NotFound("Requisition not found.");
        }

        if (requisition.Status != RequisitionStatuses.Pending && requisition.Status != RequisitionStatuses.Backlog)
        {
            return BadRequest("This request is not waiting for picking.");
        }

        var backlogReason = request.Remark?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(backlogReason) || backlogReason.Length > 500)
            return BadRequest("กรุณาระบุเหตุผลที่ยังไม่จ่าย ไม่เกิน 500 ตัวอักษร");

        requisition.BacklogReason = backlogReason;
        requisition.Status = RequisitionStatuses.Backlog;
        await dbContext.SaveChangesAsync();
        await transaction.CommitAsync();
        await PublishRequesterStatusChanged(requisition);

        return Ok(new
        {
            requisition.HeaderId,
            Status = RequisitionStatuses.GetName(requisition.Status),
        });
    }

    [HttpPost("{headerId:int}/deny")]
    [RequireStaffMenu(10)]
    public async Task<IActionResult> DenyRequisition(int headerId, RejectRequisitionDto request)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        if (request.EmployeeId <= 0)
        {
            return BadRequest("Employee ID is required.");
        }

        var requisition = await dbContext.StockHeaders
            .Include(header => header.Details)
            .FirstOrDefaultAsync(header => header.HeaderId == headerId && header.DocType == RequisitionDocType);

        if (requisition is null)
        {
            return NotFound("Requisition not found.");
        }

        if (requisition.Status == RequisitionStatuses.Backlog)
            return BadRequest("คำขอสถานะค้างไม่สามารถบันทึกไม่อนุมัติได้");

        if (requisition.Status != RequisitionStatuses.AwaitingApproval && requisition.Status != RequisitionStatuses.Pending)
        {
            return BadRequest("This request cannot be rejected in its current status.");
        }

        if (string.IsNullOrWhiteSpace(request.Remark) || request.Remark.Trim().Length > 500)
            return BadRequest("กรุณาระบุเหตุผลที่ไม่อนุมัติ ไม่เกิน 500 ตัวอักษร");

        requisition.DenialReason = request.Remark.Trim();
        foreach (var detail in requisition.Details.Where(detail => RequisitionProgress.GetBacklogQty(detail) > 0))
        {
            RequisitionProgress.RecordDenial(detail);
            detail.DenyRemark = request.Remark?.Trim() ?? string.Empty;
        }
        RequisitionProgress.SyncStatus(requisition);
        await dbContext.SaveChangesAsync();
        await transaction.CommitAsync();
        await PublishRequesterStatusChanged(requisition);

        return Ok(new
        {
            requisition.HeaderId,
            Status = RequisitionStatuses.GetName(requisition.Status),
        });
    }

    [HttpPost("{headerId:int}/items/{detailId:int}/deny")]
    [RequireStaffMenu(10)]
    public async Task<IActionResult> DenyRequisitionItem(int headerId, int detailId, RejectRequisitionDto request)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        if (request.EmployeeId <= 0) return BadRequest("Employee ID is required.");
        if (string.IsNullOrWhiteSpace(request.Remark) || request.Remark.Trim().Length > 500)
            return BadRequest("กรุณาระบุเหตุผลที่ไม่อนุมัติ ไม่เกิน 500 ตัวอักษร");

        var requisition = await dbContext.StockHeaders
            .Include(header => header.Details)
            .FirstOrDefaultAsync(header => header.HeaderId == headerId && header.DocType == RequisitionDocType);
        if (requisition is null) return NotFound("Requisition not found.");
        if (requisition.Status != RequisitionStatuses.AwaitingApproval
            && requisition.Status != RequisitionStatuses.Pending
            && requisition.Status != RequisitionStatuses.Backlog)
            return BadRequest("This request cannot be changed in its current status.");

        var detail = requisition.Details.FirstOrDefault(item => item.DetailId == detailId);
        if (detail is null) return NotFound("Requisition item not found.");
        if (RequisitionProgress.GetBacklogQty(detail) <= 0)
            return BadRequest("This requisition item has no remaining quantity.");
        if (RequisitionProgress.GetFulfilledQty(detail) > 0)
            return BadRequest("จ่ายสินค้ารายการนี้แล้ว จึงไม่สามารถบันทึกไม่อนุมัติได้");

        RequisitionProgress.RecordDenial(detail);
        detail.Remark = request.ItemRemark?.Trim() ?? detail.Remark;
        detail.DenyRemark = request.Remark?.Trim() ?? string.Empty;
        RequisitionProgress.SyncStatus(requisition);
        await dbContext.SaveChangesAsync();
        await transaction.CommitAsync();
        await PublishRequesterStatusChanged(requisition);

        return Ok(new
        {
            requisition.HeaderId,
            DetailId = detail.DetailId,
            DeniedQty = RequisitionProgress.GetDeniedQty(detail),
            BacklogQty = RequisitionProgress.GetBacklogQty(detail),
            detail.DenyRemark,
            detail.Remark,
            StatusId = requisition.Status,
            Status = RequisitionStatuses.GetName(requisition.Status),
        });
    }

    private async Task<string?> ValidateRequisition(CreateRequisitionDto request)
    {
        if (request.EmployeeId <= 0 && string.IsNullOrWhiteSpace(request.RequesterName))
        {
            return "Requester name is required.";
        }

        if (string.IsNullOrWhiteSpace(request.Department))
        {
            return "Department is required.";
        }

        if (request.Items is null || request.Items.Count == 0)
        {
            return "At least one item is required.";
        }

        if (request.Items.Count > MaxItemsPerRequisition)
        {
            return $"A requisition can contain at most {MaxItemsPerRequisition} items.";
        }

        if (request.IsUrgent && string.IsNullOrWhiteSpace(request.UrgentRemark))
        {
            return "Urgent reason is required.";
        }

        // ผู้ขอเบิกตรวจสอบจากฐานข้อมูล HR ตั้งแต่หน้า Login แล้ว
        // จึงไม่บังคับให้มีรายการพนักงานซ้ำอยู่ในตาราง Employee ของระบบสต๊อก

        if (request.Items.Any(item => item is null || string.IsNullOrWhiteSpace(item.Code)
            || item.Quantity <= 0 || item.Quantity > int.MaxValue
            || item.Quantity != Math.Truncate(item.Quantity)))
        {
            return "Product code and positive whole-number quantity within the supported range are required.";
        }

        var duplicateProduct = request.Items
            .GroupBy(item => item.Code?.Trim(), StringComparer.OrdinalIgnoreCase)
            .FirstOrDefault(group => !string.IsNullOrWhiteSpace(group.Key) && group.Count() > 1);

        if (duplicateProduct is not null)
        {
            return $"Product {duplicateProduct.Key} is duplicated in this requisition.";
        }

        var products = await GetProducts(request.Items);

        foreach (var item in request.Items)
        {
            if (!products.TryGetValue(item.Code.Trim(), out var product))
            {
                return $"Product {item.Code} does not exist.";
            }

            if (!string.Equals(product.Status, "Active", StringComparison.OrdinalIgnoreCase))
            {
                return $"Product {item.Code} is not active.";
            }
            var readinessError = ProductReadiness.ValidateForIssue(product);
            if (readinessError is not null) return readinessError;
        }

        return null;
    }

    private async Task<Dictionary<string, Product>> GetProducts(IReadOnlyList<CreateStockIssueDetailDto> items)
    {
        var productIds = items.Select(item => item.Code.Trim()).Distinct().ToList();

        return await dbContext.Products
            .Where(product => productIds.Contains(product.ProductId))
            .ToDictionaryAsync(product => product.ProductId);
    }

    private static Dictionary<int, int> BuildIssueQuantities(IReadOnlyList<ApproveRequisitionItemDto> requestItems)
    {
        return requestItems
            .GroupBy(item => item.DetailId)
            .ToDictionary(group => group.Key, group => group.Sum(item => item.Quantity));
    }

    private static string? ValidateIssueQuantities(
        IEnumerable<StockDetail> details,
        IReadOnlyDictionary<int, int> issueQuantities)
    {
        var detailById = details.ToDictionary(detail => detail.DetailId);

        foreach (var (detailId, issueQty) in issueQuantities)
        {
            if (!detailById.TryGetValue(detailId, out var detail))
            {
                return $"Request item {detailId} does not exist.";
            }

            var remainingQty = RequisitionProgress.GetBacklogQty(detail);

            if (issueQty < 0)
            {
                return $"Issued quantity for product {detail.ProductId} cannot be negative.";
            }

            if (issueQty > remainingQty)
            {
                return $"Issued quantity for product {detail.ProductId} is more than remaining request. Remaining: {remainingQty}.";
            }
        }

        return null;
    }

    private async Task<string?> ValidateStockAvailability(IReadOnlyDictionary<int, int> issueQuantities)
    {
        var details = await dbContext.StockDetails
            .Where(detail => issueQuantities.Keys.Contains(detail.DetailId))
            .ToListAsync();
        var requestedQtyByProduct = details
            .GroupBy(detail => detail.ProductId)
            .ToDictionary(group => group.Key, group => group.Sum(detail => issueQuantities[detail.DetailId]));
        var productIds = requestedQtyByProduct.Keys.ToList();
        var balances = await dbContext.StockBalances
            .Where(balance => productIds.Contains(balance.ProductId) && balance.LocationId == MainLocationId)
            .ToDictionaryAsync(balance => balance.ProductId);

        foreach (var (productId, requestedQty) in requestedQtyByProduct)
        {
            var currentQty = balances.TryGetValue(productId, out var balance) ? balance.Qty : 0;

            if (currentQty < requestedQty)
            {
                return $"Stock is not enough for product {productId}. Current stock: {currentQty}, requested: {requestedQty}.";
            }
        }

        return null;
    }

    private async Task UpdateStockBalances(IEnumerable<StockDetail> details)
    {
        var productIds = details.Select(detail => detail.ProductId).Distinct().ToList();
        var balances = await dbContext.StockBalances
            .Where(balance => productIds.Contains(balance.ProductId) && balance.LocationId == MainLocationId)
            .ToDictionaryAsync(balance => balance.ProductId);

        foreach (var detail in details)
        {
            if (!balances.TryGetValue(detail.ProductId, out var balance))
            {
                throw new InvalidOperationException($"Stock balance was not found for product {detail.ProductId}.");
            }

            if (balance.Qty < detail.Qty)
            {
                throw new InvalidOperationException($"Stock is not enough for product {detail.ProductId}.");
            }

            balance.Qty -= detail.Qty;
            balance.LastUpdate = DateTime.Now;
        }
    }

    private async Task<string?> GetUnitName(string unitRef)
    {
        if (string.IsNullOrWhiteSpace(unitRef)) return null;

        await using var connection = new SqlConnection(dbContext.Database.GetConnectionString());
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT TOP (1) NULLIF(LTRIM(RTRIM(Name1)), N'')
            FROM MARSHR.HRM.dbo.Unitref
            WHERE LTRIM(RTRIM(UnitRefID)) COLLATE DATABASE_DEFAULT = @UnitRef COLLATE DATABASE_DEFAULT;
            """;
        command.Parameters.Add(new SqlParameter("@UnitRef", SqlDbType.NVarChar, 100) { Value = unitRef });

        await connection.OpenAsync();
        return (await command.ExecuteScalarAsync())?.ToString();
    }

    private static object ToRequisitionDto(
        StockHeader header,
        IReadOnlyDictionary<int, Employee> employees,
        IReadOnlyDictionary<string, StockBalance> balances)
    {
        var employeeId = int.TryParse(header.EmployeeId, out var parsedEmployeeId) ? parsedEmployeeId : 0;
        employees.TryGetValue(employeeId, out var employee);
        var department = GetRequisitionDepartment(header);
        var requesterName = GetRequisitionRequester(header);
        var userRemark = ExtractUserRemark(header.Remark);

        return new
        {
            header.HeaderId,
            header.RequestNo,
            CreatedAt = header.TransactionDate,
            header.ApprovedAt,
            header.ApprovedBy,
            Department = department,
            Division = header.Division,
            UnitRef = header.UnitRef,
            UnitName = header.UnitName,
            EmployeeId = employeeId,
            // ชื่อที่กรอกในใบคำขอคือผู้ขอเบิกจริง จึงต้องมีลำดับสูงกว่าข้อมูลพนักงานเดิม
            EmployeeName = requesterName ?? employee?.EmployeeName ?? header.EmployeeId,
            RequesterName = requesterName ?? employee?.EmployeeName ?? header.EmployeeId,
            IsUrgent = header.IsUrgent,
            IsHousekeeping = header.IsHousekeeping,
            Status = RequisitionStatuses.GetName(header.Status),
            StatusId = header.Status,
            TotalItems = header.Details.Count,
            TotalQty = header.Details.Sum(RequisitionProgress.GetBacklogQty),
            TotalRequestedQty = header.Details.Sum(RequisitionProgress.GetRequestedQty),
            TotalFulfilledQty = header.Details.Sum(RequisitionProgress.GetFulfilledQty),
            TotalBacklogQty = header.Details.Sum(RequisitionProgress.GetBacklogQty),
            UrgentRemark = header.UrgentRemark,
            BacklogReason = header.BacklogReason,
            DenialReason = header.DenialReason,
            UserRemark = userRemark,
            Items = header.Details.OrderBy(detail => detail.DetailId).Select((detail, index) => new
            {
                detail.DetailId,
                LineNo = index + 1,
                Code = detail.ProductId,
                detail.Barcode,
                detail.ProductName,
                detail.Remark,
                detail.Category,
                Quantity = detail.Qty,
                FulfilledQty = RequisitionProgress.GetFulfilledQty(detail),
                DeniedQty = RequisitionProgress.GetDeniedQty(detail),
                detail.DenyRemark,
                BacklogQty = RequisitionProgress.GetBacklogQty(detail),
                AvailableQty = balances.TryGetValue(detail.ProductId, out var balance) ? balance.Qty : 0,
                Unit = detail.Unit,
            }),
        };
    }

    private async Task PublishRequesterStatusChanged(StockHeader requisition)
    {
        if (!int.TryParse(requisition.EmployeeId, out var employeeId) || employeeId <= 0)
        {
            return;
        }

        await notificationHub.Clients
            .Group(NotificationHub.RequesterGroup(employeeId))
            .SendAsync("RequisitionStatusChanged", new
            {
                requisition.HeaderId,
                RequestNo = requisition.RequestNo,
                StatusId = requisition.Status,
            });
        await notificationHub.Clients
            .Group(NotificationHub.UnitGroup(requisition.UnitRef))
            .SendAsync("DepartmentRequisitionStatusChanged", new
            {
                requisition.HeaderId,
                RequestNo = requisition.RequestNo,
                EmployeeId = employeeId,
                EmployeeName = requisition.RequesterName,
                StatusId = requisition.Status,
            });
    }

    private async Task<int> GetDailyRequestSequence(StockHeader header)
    {
        var documentDate = header.TransactionDate.Date;
        var nextDate = documentDate.AddDays(1);

        return await dbContext.StockHeaders
            .AsNoTracking()
            .Where(item =>
                item.DocType == RequisitionDocType
                && item.TransactionDate >= documentDate
                && item.TransactionDate < nextDate
                && item.HeaderId <= header.HeaderId)
            .CountAsync();
    }

    private static string FormatRequestNo(StockHeader header, int sequence)
    {
        var datePart = header.TransactionDate.ToString("yyMMdd", CultureInfo.InvariantCulture);
        var sequencePart = sequence.ToString("0000", CultureInfo.InvariantCulture);
        return $"RQ-{datePart}-{sequencePart}";
    }

    private static string BuildRemark(string department, string remark, string requesterName)
    {
        var safeDepartment = department.Trim();
        var safeRemark = remark.Trim();
        var safeRequesterName = requesterName.Trim();
        var parts = new List<string> { $"Department: {safeDepartment}" };

        if (!string.IsNullOrWhiteSpace(safeRequesterName))
        {
            parts.Add($"Requester: {safeRequesterName}");
        }

        if (!string.IsNullOrWhiteSpace(safeRemark))
        {
            parts.Add($"Remark: {safeRemark}");
        }

        return string.Join(" | ", parts);
    }

    private static string GetRequesterKey(CreateRequisitionDto request)
    {
        return request.EmployeeId > 0
            ? request.EmployeeId.ToString()
            : request.RequesterName.Trim()[..Math.Min(request.RequesterName.Trim().Length, 20)];
    }

    private static string ExtractDepartment(string remark)
    {
        const string prefix = "Department:";
        var parts = remark.Split('|', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        var departmentPart = parts.FirstOrDefault(part => part.StartsWith(prefix, StringComparison.OrdinalIgnoreCase));

        return departmentPart is null ? remark : departmentPart[prefix.Length..].Trim();
    }

    private static string ExtractUserRemark(string remark)
    {
        const string prefix = "Remark:";
        var parts = remark.Split('|', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        var remarkPart = parts.FirstOrDefault(part => part.StartsWith(prefix, StringComparison.OrdinalIgnoreCase));

        return remarkPart is null ? string.Empty : remarkPart[prefix.Length..].Trim();
    }

    private static string ExtractDisplayRemark(string remark)
    {
        var parts = remark.Split('|', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        var displayParts = new List<string>();

        foreach (var part in parts)
        {
            if (part.StartsWith("Department:", StringComparison.OrdinalIgnoreCase)
                || part.StartsWith("Requester:", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (part.StartsWith("Remark:", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            displayParts.Add(ToDisplayWorkflowRemark(part));
        }

        return string.Join(" | ", displayParts.Where(item => !string.IsNullOrWhiteSpace(item)));
    }

    private static string ToDisplayWorkflowRemark(string remarkPart)
    {
        var colonIndex = remarkPart.IndexOf(':');
        var action = colonIndex >= 0 ? remarkPart[..colonIndex].Trim() : remarkPart.Trim();
        var note = colonIndex >= 0 ? remarkPart[(colonIndex + 1)..].Trim() : string.Empty;
        var label = action switch
        {
            var value when value.StartsWith("Completed by", StringComparison.OrdinalIgnoreCase) => "ได้ของครบ",
            var value when value.StartsWith("Partial issue by", StringComparison.OrdinalIgnoreCase) => "จ่ายบางส่วน",
            var value when value.StartsWith("Backlog by", StringComparison.OrdinalIgnoreCase) => "ค้าง",
            var value when value.StartsWith("Denied by", StringComparison.OrdinalIgnoreCase) => "ไม่อนุมัติ",
            _ => action,
        };

        return string.IsNullOrWhiteSpace(note) ? string.Empty : note;
    }

    private static string? ExtractRequester(string remark)
    {
        const string prefix = "Requester:";
        var parts = remark.Split('|', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        var requesterPart = parts.FirstOrDefault(part => part.StartsWith(prefix, StringComparison.OrdinalIgnoreCase));

        return requesterPart is null ? null : requesterPart[prefix.Length..].Trim();
    }

    private static string GetRequisitionDepartment(StockHeader header)
    {
        return string.IsNullOrWhiteSpace(header.Department)
            ? ExtractDepartment(header.Remark)
            : header.Department.Trim();
    }

    private static string? GetRequisitionRequester(StockHeader header)
    {
        return string.IsNullOrWhiteSpace(header.RequesterName)
            ? ExtractRequester(header.Remark)
            : header.RequesterName.Trim();
    }

}
